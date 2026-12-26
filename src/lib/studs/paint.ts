import { CHANNELS, TALLEST, type StudField } from "./field";

/** Colours for one ground: the surface from top to bottom, a resting stud, a stud a wave passes, and a raised mark. */
export type Palette = { top: string; bottom: string; stud: string; wave: string; mark: string; /** How much holes and shadows show, 0 to 1. */ depth: number };

const VERTEX = `attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }`;

/*
 * One pass over the screen. Each pixel looks along the line of sight for the nearest stud (a rounded pin seen
 * from slightly below), then towards the lamp at the upper left for anything standing in the way.
 */
const FRAGMENT = `
precision highp float;
uniform vec2 uView, uGrid, uOrigin, uHub;
uniform float uScale, uPitch, uSpread, uTurn;
uniform vec2 uDepth;
uniform vec3 uTop[2], uBottom[2], uStud[2], uWave[2], uMark[2];
uniform sampler2D uData, uSoft;
const float TALL = ${TALLEST.toFixed(2)};
const float R = .4;
const vec2 LEAN = vec2(0., -.34);
const vec3 LAMP = normalize(vec3(-.62, -.72, .95));

vec4 stud(vec2 cell) {
  if (cell.x < 0. || cell.y < 0. || cell.x >= uGrid.x || cell.y >= uGrid.y) return vec4(0.);
  return texture2D(uData, (cell + .5) / uGrid);
}
vec3 pick(vec3 c[2], float turned) { return mix(c[0], c[1], turned); }
float turnedAt(vec2 px, float soft) { return max(uTurn, uSpread <= 0. ? 0. : smoothstep(uSpread + soft, uSpread - soft, distance(px, uHub))); }

float shade(vec2 q, float z, vec2 self) {
  float dark = 0.;
  for (int k = 1; k <= 4; k++) {
    float t = float(k) * .34;
    vec2 at = q + LAMP.xy / LAMP.z * t * .8;
    vec2 cell = floor(at + .5);
    if (cell == self) continue;
    vec4 s = stud(cell);
    float r = R * s.a;
    dark = max(dark, smoothstep(r + .12, r - .16, distance(at, cell)) * smoothstep(.02, .4, s.r * TALL - z - t * .8));
  }
  return 1. - .72 * dark;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uScale;
  vec2 q = (px - uOrigin) / uPitch;
  float fine = 1. / (uScale * uPitch);
  vec2 home = floor(q + .5);

  float turned = turnedAt(px, 1.5);
  // A light surface shows its holes and shadows less than a dark one.
  float depth = mix(uDepth.x, uDepth.y, turned);
  // Most of the surface lies flat, and nothing there can throw a shadow. Knowing that saves most of the work.
  bool shaded = texture2D(uSoft, (home + .5) / uGrid).r > .12;
  vec4 own = stud(home);
  vec3 color = vec3(0.);
  float left = 1.;

  // From front to back. Tall studs lean up the screen, so one in the next row can stand before the one in this row.
  for (int k = 1; k >= 0; k--) {
    vec2 cell = home + vec2(0., float(k));
    vec4 s = k == 0 ? own : stud(cell);
    float r = R * s.a, h = s.r * TALL * s.a;
    if (r < .03 || (k == 1 && r + h * .34 + fine * .5 < .5)) continue;
    vec2 u = q - cell;
    float tip = h - r, cover, z;
    vec3 n;
    float a = 1. + dot(LEAN, LEAN), b = dot(u, LEAN) + tip, c = dot(u, u) + tip * tip - r * r;
    float disc = b * b - a * c;
    z = disc > 0. ? (b + sqrt(disc)) / a : 0.;
    if (tip <= 0.) {
      float edge = sqrt(max(0., h * (2. * r - h)));
      cover = smoothstep(edge + fine * .5, edge - fine * .7, length(u - LEAN * h * .5));
      n = normalize(vec3(u - LEAN * z, max(z - tip, .001)));
    } else {
      vec2 top = LEAN * tip;
      float along = clamp(dot(u, top) / max(dot(top, top), .0001), 0., 1.);
      cover = smoothstep(r + fine * .5, r - fine * .7, length(u - top * along));
      n = vec3((u - LEAN * z) / r, (z - tip) / r);
      if (z < tip || disc <= 0.) {
        float l2 = dot(LEAN, LEAN), ul = dot(u, LEAN);
        z = clamp((ul + sqrt(max(0., ul * ul - l2 * (dot(u, u) - r * r)))) / l2, 0., tip);
        n = vec3((u - LEAN * z) / r, .12);
      }
      n = normalize(n);
    }
    if (cover <= 0.) continue;
    float mine = turnedAt(uOrigin + cell * uPitch, uPitch);
    vec3 base = mix(mix(pick(uStud, mine), pick(uWave, mine), min(1., s.g * 1.1)), pick(uMark, mine), smoothstep(.12, .7, s.b));
    float lit = max(0., dot(n, LAMP));
    float foot = mix(.5, 1., smoothstep(0., .8, z));
    float block = k == 0 && !shaded ? 1. : shade(u + cell - LEAN * z, z + .06, cell);
    float glow = max(s.g * mix(.5, .72, depth), s.b * .52 * depth);
    vec3 body = base * (mix(.62, .34, depth) * foot + mix(.5, .8, depth) * lit * block + glow);
    body += vec3(1., .97, .9) * pow(max(0., dot(n, normalize(LAMP + vec3(0., .2, 1.)))), 26.) * mix(.34, .2, depth) * block * (.35 + max(s.g, s.b));
    color += left * cover * body;
    left *= 1. - cover;
    if (left <= .002) break;
  }

  // The surface itself, wherever no stud hides it.
  if (left > .002) {
    vec3 ground = mix(pick(uTop, turned), pick(uBottom, turned), smoothstep(0., 1., px.y * uScale / uView.y));
    // A soft pool of lamp light, upper left.
    ground *= 1. + .16 * exp(-pow(length((px * uScale / uView - vec2(.18, .06)) * vec2(1., 1.5)) / .62, 2.));
    vec4 near = texture2D(uSoft, (q + .5) / uGrid);
    float here = near.a;
    // Smooth patches are toned to match the studs around them, so words never sit in a visible box.
    ground *= mix(1. - .19 * depth, 1., clamp(here, 0., 1.)) * (depth < .9 ? mix(.965, 1., here) : 1.);
    if (here > .01) {
      // Lit studs spill light onto the surface around them.
      vec4 spill = texture2D(uSoft, (q + vec2(1.2, .6) + .5) / uGrid) + texture2D(uSoft, (q + vec2(-1.2, .6) + .5) / uGrid) + texture2D(uSoft, (q + vec2(0., -1.3) + .5) / uGrid) + near;
      ground += (pick(uWave, turned) * spill.g * .075 + pick(uMark, turned) * spill.b * .024) * here * depth;
    }
    ground *= 1. - .34 * depth * own.a * smoothstep(R + .2, R - .05, distance(q, home));
    if (shaded && here > .01) ground *= mix(1., shade(q, 0., vec2(-9.)), here * mix(.55, 1., depth));
    color += left * ground;
  }
  // A grain too fine to see keeps the dark gradient from showing bands.
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 160.;
  gl_FragColor = vec4(color, 1.);
}`;

/** Copies the numbers, with each height replaced by the tallest of it and its three neighbours towards the lamp. */
export function lampward(data: Uint8Array, out: Uint8Array, cols: number): void {
  out.set(data);
  const line = cols * CHANNELS;
  for (let i = 0; i < data.length; i += CHANNELS) {
    const left = i % line !== 0, up = i >= line;
    let tall = data[i]!;
    if (left && data[i - CHANNELS]! > tall) tall = data[i - CHANNELS]!;
    if (up && data[i - line]! > tall) tall = data[i - line]!;
    if (left && up && data[i - line - CHANNELS]! > tall) tall = data[i - line - CHANNELS]!;
    out[i] = tall;
  }
}

const rgb = (hex: string): [number, number, number] => {
  // Build tools shorten #ffffff to #fff.
  const digits = hex.trim().slice(1);
  const n = Number.parseInt(digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits, 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const KEYS = ["top", "bottom", "stud", "wave", "mark"] as const;
const NAMES = { top: "uTop", bottom: "uBottom", stud: "uStud", wave: "uWave", mark: "uMark" } as const;

export type Frame = { hub: { x: number; y: number }; pitch: number; spread: number; turn: number; from: Palette; to: Palette };
export type Painter = { size: (width: number, height: number, scale: number) => void; draw: (field: StudField, frame: Frame) => void; end: () => void };

/** Null when this phone can't draw it. The screen then uses plain colour and type, which say the same thing. */
export function createPainter(canvas: HTMLCanvasElement): Painter | null {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (process.env.NODE_ENV !== "production") console.error(gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s)).join("\n"));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, "at"));
  gl.vertexAttribPointer(gl.getAttribLocation(program, "at"), 2, gl.FLOAT, false, 0, 0);

  const at = (name: string) => gl.getUniformLocation(program, name);
  const spots = { view: at("uView"), grid: at("uGrid"), origin: at("uOrigin"), hub: at("uHub"), scale: at("uScale"), pitch: at("uPitch"), spread: at("uSpread"), turn: at("uTurn"), depth: at("uDepth") };
  const colours = KEYS.map((key) => [key, at(NAMES[key])] as const);
  // The numbers twice: exact for the studs themselves, blended for the light they spill. In the blended ones the height
  // is the tallest stud that could stand between this one and the lamp.
  [gl.NEAREST, gl.LINEAR].forEach((filter, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  });
  gl.uniform1i(at("uData"), 0);
  gl.uniform1i(at("uSoft"), 1);
  let scale = 1, soft = new Uint8Array(0);

  return {
    size(width, height, density) {
      scale = density;
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    draw(field, { hub, pitch, spread, turn, from, to }) {
      if (gl.isContextLost() || field.data.length !== field.cols * field.rows * CHANNELS || field.cols === 0) return;
      if (soft.length !== field.data.length) soft = new Uint8Array(field.data.length);
      lampward(field.data, soft, field.cols);
      [field.data, soft].forEach((data, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, field.cols, field.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      });
      gl.uniform2f(spots.view, canvas.width, canvas.height);
      gl.uniform2f(spots.grid, field.cols, field.rows);
      gl.uniform2f(spots.origin, field.origin.x, field.origin.y);
      gl.uniform2f(spots.hub, hub.x, hub.y);
      gl.uniform1f(spots.scale, scale);
      gl.uniform1f(spots.pitch, pitch);
      gl.uniform1f(spots.spread, spread);
      gl.uniform1f(spots.turn, turn);
      gl.uniform2f(spots.depth, from.depth, to.depth);
      for (const [key, spot] of colours) gl.uniform3fv(spot, [...rgb(from[key]), ...rgb(to[key])]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    end: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}

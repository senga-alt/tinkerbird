import type { Box, StudField } from "./field";

/** Large raised signs, so a screen with no picture can still be told apart from across a shop. */
export type Sign = "speaker" | "speaker-off" | "rings-off" | "question" | "clock" | "twice" | "part" | "gap" | "scan" | "tabs" | "stop" | "stall" | "share" | "moon" | "phones";

export type Figure = { text: string; box: Box; family: string; weight: string };

/** How finely each stud is sampled, across and down. */
const FINE = 4;

type Pen = CanvasRenderingContext2D;
const line = (c: Pen, ...points: [number, number][]) => { c.beginPath(); points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
const arc = (c: Pen, x: number, y: number, r: number, from = 0, to = 360) => { c.beginPath(); c.arc(x, y, r, (from * Math.PI) / 180, (to * Math.PI) / 180); c.stroke(); };
/** A stroke through the sign with a gap either side of it, so it reads as crossed out. */
const cross = (c: Pen) => {
  c.save(); c.globalCompositeOperation = "destination-out"; c.lineWidth = 27; line(c, [14, 14], [86, 86]); c.restore();
  c.lineWidth = 11; line(c, [13, 13], [87, 87]);
};

const speaker = (c: Pen) => {
  c.beginPath(); c.moveTo(12, 38); c.lineTo(28, 38); c.lineTo(50, 18); c.lineTo(50, 82); c.lineTo(28, 62); c.lineTo(12, 62); c.closePath(); c.fill(); c.lineWidth = 6; c.stroke();
  c.lineWidth = 9; arc(c, 52, 50, 17, -48, 48); arc(c, 52, 50, 34, -48, 48);
};

// Each is drawn in a 100 by 100 square.
const SIGNS: Record<Sign, (c: Pen, part: number) => void> = {
  speaker,
  "speaker-off": (c) => { speaker(c); cross(c); },
  "rings-off": (c) => { c.lineWidth = 9; arc(c, 50, 50, 40); arc(c, 50, 50, 22); c.beginPath(); c.arc(50, 50, 6, 0, 7); c.fill(); cross(c); },
  question: (c) => { c.lineWidth = 13; c.beginPath(); c.arc(50, 34, 22, Math.PI * 1.02, Math.PI * 0.32); c.quadraticCurveTo(50, 60, 50, 69); c.stroke(); c.beginPath(); c.arc(50, 90, 8, 0, 7); c.fill(); },
  clock: (c) => { c.lineWidth = 10; arc(c, 50, 50, 40); line(c, [50, 26], [50, 51], [67, 61]); },
  twice: (c) => { c.lineWidth = 10; arc(c, 35, 35, 25); c.save(); c.globalCompositeOperation = "destination-out"; c.beginPath(); c.arc(63, 63, 38, 0, 7); c.fill(); c.restore(); arc(c, 63, 63, 27); line(c, [63, 51], [63, 75]); line(c, [51, 63], [75, 63]); },
  part: (c, part) => {
    // Drawn on a wide strip: what landed stands up, what is missing is only an outline.
    c.lineWidth = 3.4; c.globalAlpha = 0.7; c.beginPath(); c.roundRect(3, 36, 94, 28, 14); c.stroke();
    c.globalAlpha = 1; c.save(); c.beginPath(); c.roundRect(3, 36, 94, 28, 14); c.clip(); // However little has landed, some of it shows.
    c.fillRect(0, 30, 3 + 94 * Math.max(part, 0.07), 40); c.restore();
  },
  gap: (c) => { c.lineWidth = 9; for (const [x, h] of [[8, 14], [25, 30], [75, 30], [92, 14]] as const) line(c, [x, 50 - h], [x, 50 + h]); for (const x of [42, 58]) { c.beginPath(); c.arc(x, 50, 4.2, 0, 7); c.fill(); } },
  scan: (c) => {
    c.lineWidth = 9;
    for (const [x, y, sx, sy] of [[8, 8, 1, 1], [92, 8, -1, 1], [8, 92, 1, -1], [92, 92, -1, -1]] as const) line(c, [x, y + 24 * sy], [x, y], [x + 24 * sx, y]);
    for (const [x, y] of [[30, 30], [54, 30], [30, 54]] as const) { c.lineWidth = 6; c.strokeRect(x, y, 16, 16); }
    c.fillRect(55, 55, 7, 7); c.fillRect(65, 65, 8, 8); c.fillRect(65, 52, 7, 7); c.fillRect(52, 66, 7, 7);
  },
  tabs: (c) => { c.lineWidth = 9; c.globalAlpha = 0.45; c.beginPath(); c.roundRect(10, 12, 56, 56, 10); c.stroke(); c.globalAlpha = 1; c.save(); c.globalCompositeOperation = "destination-out"; c.fillRect(24, 26, 74, 74); c.restore(); c.beginPath(); c.roundRect(34, 36, 56, 52, 10); c.stroke(); line(c, [34, 53], [90, 53]); },
  // A market stall: a striped awning on two posts, and a counter.
  stall: (c) => {
    c.lineWidth = 7; c.beginPath(); c.moveTo(20, 12); c.lineTo(80, 12); c.lineTo(94, 36); c.lineTo(6, 36); c.closePath(); c.fill(); c.stroke();
    for (let i = 0; i < 4; i += 1) { c.beginPath(); c.arc(17 + i * 22, 38, 11, 0, Math.PI); c.fill(); }
    c.save(); c.globalCompositeOperation = "destination-out"; c.lineWidth = 4.5; for (const [a, b] of [[36, 28], [50, 50], [64, 72]] as const) line(c, [a, 8], [b, 50]); c.restore();
    c.lineWidth = 7; line(c, [14, 54], [14, 92]); line(c, [86, 54], [86, 92]); c.fillRect(10, 68, 80, 8);
  },
  // The iPhone's own Share button, so people know what to look for.
  share: (c) => {
    c.lineWidth = 9; line(c, [36, 40], [22, 40], [22, 90], [78, 90], [78, 40], [64, 40]);
    line(c, [50, 64], [50, 12]); line(c, [33, 28], [50, 11], [67, 28]);
  },
  moon: (c) => { c.beginPath(); c.arc(47, 53, 40, 0, 7); c.fill(); c.save(); c.globalCompositeOperation = "destination-out"; c.beginPath(); c.arc(66, 36, 33, 0, 7); c.fill(); c.restore(); },
  // Two phones, the nearer one whole.
  phones: (c) => {
    c.lineWidth = 8; c.globalAlpha = 0.45; c.beginPath(); c.roundRect(12, 8, 40, 68, 9); c.stroke(); c.globalAlpha = 1;
    c.save(); c.globalCompositeOperation = "destination-out"; c.beginPath(); c.roundRect(34, 16, 62, 90, 16); c.fill(); c.restore();
    c.beginPath(); c.roundRect(46, 26, 42, 68, 9); c.stroke(); line(c, [62, 80], [72, 80]);
  },
  stop: (c) => { c.lineWidth = 14; line(c, [50, 14], [50, 62]); c.beginPath(); c.arc(50, 86, 8.5, 0, 7); c.fill(); },
};

let sheet: CanvasRenderingContext2D | null = null;

/** Which studs a figure and a sign cover, 0 to 1 each. The edges are partly covered, which keeps curves smooth. */
export function cover(field: StudField, pitch: number, figure: Figure | null, sign: { sign: Sign; part: number; box: Box } | null): Float32Array | null {
  if (!figure && !sign) return null;
  const { cols, rows, origin } = field;
  sheet ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const c = sheet;
  if (!c) return null;
  c.canvas.width = cols * FINE;
  c.canvas.height = rows * FINE;
  // From here on the sheet is measured in the page's own pixels.
  const k = FINE / pitch;
  c.setTransform(k, 0, 0, k, -(origin.x - pitch / 2) * k, -(origin.y - pitch / 2) * k);
  c.fillStyle = c.strokeStyle = "#fff";
  c.lineCap = c.lineJoin = "round";

  if (figure && figure.box.w > 0) {
    const { text, box, family, weight } = figure;
    c.font = `${weight} 100px ${family}`;
    c.fontKerning = "normal";
    c.letterSpacing = "3px";
    const size = c.measureText(text);
    const wide = size.actualBoundingBoxRight + size.actualBoundingBoxLeft;
    const tall = size.actualBoundingBoxAscent + size.actualBoundingBoxDescent;
    if (wide > 0 && tall > 0) {
      c.save();
      c.translate(box.x, box.y);
      c.scale(box.w / wide, box.h / tall);
      c.fillText(text, size.actualBoundingBoxLeft, size.actualBoundingBoxAscent);
      c.restore();
    }
    c.letterSpacing = "0px";
  }
  if (sign && sign.box.w > 0) {
    const { box } = sign;
    const side = sign.sign === "part" ? Math.min(box.w, box.h * 2.6) : Math.min(box.w, box.h, 600) * 0.84;
    c.save();
    c.translate(box.x + (box.w - side) / 2, box.y + (box.h - side) / 2);
    c.scale(side / 100, side / 100);
    SIGNS[sign.sign](c, Math.min(1, Math.max(0, sign.part)));
    c.restore();
  }

  const pixels = c.getImageData(0, 0, cols * FINE, rows * FINE).data;
  const out = new Float32Array(cols * rows);
  for (let row = 0, i = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1, i += 1) {
    let sum = 0;
    for (let y = 0; y < FINE; y += 1) for (let x = 0; x < FINE; x += 1) sum += pixels[((row * FINE + y) * cols * FINE + col * FINE + x) * 4 + 3]!;
    const share = sum / (255 * FINE * FINE);
    out[i] = share < 0.22 ? 0 : Math.min(1, share * 1.35);
  }
  return out;
}

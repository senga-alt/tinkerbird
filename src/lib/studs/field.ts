/**
 * The field of studs behind every screen, as numbers only: how high each stud stands and how brightly it is lit.
 * It draws nothing, so its rules can be tested. `paint.ts` turns these numbers into light and shadow.
 */
/** How long an object takes to fall. The colour, the words and the chime all wait until it touches. */
export const FALL_MS = 340;

export type Box = { x: number; y: number; w: number; h: number };

/** What the counter is doing, as movement. Still is the only honest picture of a counter that can't hear. */
export type Mood = "listening" | "checking" | "starting" | "still";

export type Layout = {
  width: number;
  height: number;
  pitch: number;
  /** Where the studs are. Outside it the surface is smooth, for words and buttons. */
  region: Box;
  /** Smooth patches inside the region, under words. */
  clear: readonly Box[];
  /** Where sound comes from and objects land. */
  hub: { x: number; y: number };
};

/** Bytes per stud: height, light, mark (part of a figure or sign), presence. */
export const CHANNELS = 4;
/** A stud's full height, in pitches. The painter uses the same number. */
export const TALLEST = 2.2;

const MARK_HEIGHT = 0.62;
const WAVE_HEIGHT = 0.42;
const REST_HEIGHT = 0.05;
/** How fast sound crosses the surface, in units a second. One unit is about a quarter of the short side. */
const SOUND_SPEED = 5.2;
const HISTORY = 256;
const HISTORY_HZ = 60;
const TAP_LIFE = 0.9;
/** Figures move in steps this short, however slow the phone. Longer ones make the spring run away and spoil the digits. */
const SPRING_STEP = 1 / 120;

const clamp = (x: number, low = 0, high = 1) => (x < low ? low : x > high ? high : x);
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const bump = (x: number, width: number) => Math.exp(-((x / width) ** 2));

type Tap = { x: number; y: number; at: number; force: number };

export class StudField {
  cols = 0;
  rows = 0;
  /** Centre of the first stud. */
  origin = { x: 0, y: 0 };
  data = new Uint8Array(0);

  private layout: Layout = { width: 0, height: 0, pitch: 1, region: { x: 0, y: 0, w: 0, h: 0 }, clear: [], hub: { x: 0, y: 0 } };
  private unit = 1;
  private distance = new Float32Array(0);
  private presence = new Float32Array(0);
  private target = new Float32Array(0);
  private mark = new Float32Array(0);
  private speed = new Float32Array(0);
  private levels = new Float32Array(HISTORY);
  private head = 0;
  private clock = 0;
  private time = 0;
  private hum = 0;
  private pull = 0;
  private scan = 0;
  private taps: Tap[] = [];
  private landedAt: number | null = null;
  private loudAt = -10;
  mood: Mood = "still";
  /** For people who ask for less motion: figures appear at once, rings hold still, and nothing ripples. */
  calm = false;

  /** Lays the studs out again. Marks are kept only if the grid didn't change. */
  arrange(layout: Layout): boolean {
    const { width, height, pitch, region, clear, hub } = layout;
    const cols = Math.ceil(width / pitch) + 1;
    const rows = Math.ceil(height / pitch) + 1;
    const changed = cols !== this.cols || rows !== this.rows || pitch !== this.layout.pitch;
    this.layout = layout;
    this.unit = Math.min(width, height) / 3.9;
    this.origin = { x: (width - (cols - 1) * pitch) / 2, y: (height - (rows - 1) * pitch) / 2 };
    if (changed) {
      this.cols = cols;
      this.rows = rows;
      const n = cols * rows;
      this.data = new Uint8Array(n * CHANNELS);
      this.distance = new Float32Array(n);
      this.presence = new Float32Array(n);
      this.target = new Float32Array(n);
      this.mark = new Float32Array(n);
      this.speed = new Float32Array(n);
    }
    const fade = pitch * 5;
    // On a wide screen the words have the left half to themselves, and the studs fade in towards the picture.
    const beside = width > height && hub.x > width * 0.6;
    for (let row = 0, i = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1, i += 1) {
      const x = this.origin.x + col * pitch;
      const y = this.origin.y + row * pitch;
      this.distance[i] = Math.hypot(x - hub.x, y - hub.y) / this.unit;
      // Studs shrink away towards the edge of their region instead of stopping in a line.
      let p = clamp((y - region.y) / fade) * clamp((region.y + region.h - y) / fade) * clamp((x - region.x) / pitch + 0.5) * clamp((region.x + region.w - x) / pitch + 0.5);
      if (beside) p *= smooth((x - hub.x) / (width * 0.24) + 1.25);
      for (const box of clear) {
        const dx = Math.max(box.x - x, 0, x - box.x - box.w);
        const dy = Math.max(box.y - y, 0, y - box.y - box.h);
        // Words get a wide, soft clearing. A short label inside the field gets a small round one.
        p *= box.w < 90 ? smooth(Math.hypot(dx, dy) / (pitch * 4.5) - 0.15) : smooth(Math.hypot(dx, dy) / (pitch * 9) - 0.08);
      }
      this.presence[i] = p;
    }
    return changed;
  }

  /** What to raise: 0 to 1 for each stud. `null` lowers everything. `now` skips the rise. */
  raise(cover: Float32Array | null, now = this.calm): void {
    if (cover) this.target.set(cover);
    else this.target.fill(0);
    if (!now) return;
    this.mark.set(this.target);
    this.speed.fill(0);
  }

  /** A finger, or anything else that touches the surface. */
  tap(x: number, y: number, force = 1): void {
    if (this.calm) return;
    this.taps.push({ x, y, at: this.time, force });
    if (this.taps.length > 6) this.taps.shift();
  }

  /** The object touches down at the hub. */
  land(): void { this.landedAt = this.time; }
  lift(): void { this.landedAt = null; }

  /** How far the paid colour has spread from the hub, in pixels. */
  get spread(): number {
    if (this.landedAt === null) return 0;
    const reach = Math.hypot(this.layout.width, this.layout.height);
    if (this.calm) return reach;
    return reach * (1 - (1 - clamp((this.time - this.landedAt) / 0.7)) ** 2.6);
  }

  /**
   * Moves everything on by `dt` seconds. `level` is how loud the counter's own voice is right now, 0 to 1.
   * Says how soon to draw again: "rest" means nothing will change until something happens.
   */
  step(dt: number, level = 0): "rest" | "slow" | "full" {
    const d = Math.min(dt, 0.1);
    const steps = Math.max(1, Math.ceil(d / SPRING_STEP));
    const h = d / steps;
    this.time += dt;
    this.clock += dt;
    if (level > 0.02) this.loudAt = this.time;
    while (this.clock >= 1 / HISTORY_HZ) {
      this.clock -= 1 / HISTORY_HZ;
      this.head = (this.head + 1) % HISTORY;
      this.levels[this.head] = level;
    }
    const ease = this.calm ? 1 : 1 - Math.exp(-d * 5);
    this.hum += ((this.mood === "listening" ? 1 : 0) - this.hum) * ease;
    this.pull += ((this.mood === "checking" ? 1 : 0) - this.pull) * ease;
    this.scan += ((this.mood === "starting" ? 1 : 0) - this.scan) * ease;
    this.taps = this.taps.filter((tap) => this.time - tap.at < TAP_LIFE);

    const { cols, rows, data, unit, time } = this;
    const { pitch } = this.layout;
    const since = this.landedAt === null ? null : time - this.landedAt;
    const loud = !this.calm && time - this.loudAt < 2;
    const { hum, pull } = this;
    const scan = this.calm ? 0 : this.scan;
    // Held still, the rings are caught where they show best.
    const humAt = this.calm ? 1.3 : time * 2.6;
    const pullAt = this.calm ? 2.6 : time * 6.4;
    let settling = false;

    for (let row = 0, i = 0; row < rows; row += 1) {
      const y = this.origin.y + row * pitch;
      for (let col = 0; col < cols; col += 1, i += 1) {
        const smoothed = this.presence[i]!;
        const want = this.target[i]!;
        let on = this.mark[i]!;
        if (!this.calm && (Math.abs(want - on) > 0.002 || Math.abs(this.speed[i]!) > 0.01)) {
          settling = true;
          // A spring with a little give: a figure pushes up slightly too far, then sits.
          let speed = this.speed[i]!;
          for (let s = 0; s < steps; s += 1) {
            speed += ((want - on) * 520 - speed * 32) * h;
            on += speed * h;
          }
          this.speed[i] = speed;
          this.mark[i] = on;
        }
        const at = i * CHANNELS;
        // A raised stud is always whole, even where the others fade out.
        const present = Math.max(smoothed, on);
        if (present <= 0) { data[at + 3] = 0; continue; }

        const D = this.distance[i]!;
        // On a wide screen the words stand beside the hub, and a ring cut up by them only looks like a stripe.
        const near = this.layout.width > this.layout.height ? smooth((2.9 - D) / 0.9) : 1;
        let wave = 0;
        if (hum > 0.01) wave += hum * 0.95 * Math.max(0, Math.sin(D * 5 - humAt)) ** 5 * Math.exp(-D * 0.36) * near;
        if (pull > 0.01) wave += pull * 0.95 * Math.max(0, Math.sin(D * 4.2 + pullAt)) ** 4 * Math.exp(-Math.abs(D - 1.5) * 0.7) * near;
        if (scan > 0.01) wave += scan * 0.8 * Math.max(0, Math.sin((y / unit) * 1.5 - time * 3.2)) ** 14;
        if (loud) wave += this.heard(D / SOUND_SPEED) * Math.exp(-D * 0.13);
        if (since !== null && since < 1.6 && !this.calm) wave += 1.25 * bump(D - since * 6.2, 0.3) * Math.exp(-D * 0.16);
        for (const tap of this.taps) {
          const age = time - tap.at;
          const r = Math.hypot(this.origin.x + col * pitch - tap.x, y - tap.y) / unit;
          wave += tap.force * 0.75 * bump(r - age * 4.4, 0.2) * Math.exp(-age * 3.6);
        }
        // Waves pass low under a figure, so the amount can always be read.
        const mark = clamp(on, 0, 1.15);
        wave = clamp(wave * (1 - 0.75 * smooth(mark * 1.4)), 0, 1.2);

        data[at] = 255 * clamp(REST_HEIGHT + mark * MARK_HEIGHT + wave * WAVE_HEIGHT);
        data[at + 1] = 255 * clamp(wave);
        data[at + 2] = 255 * clamp(mark);
        data[at + 3] = 255 * clamp(present);
      }
    }
    if (this.calm) return "rest";
    if (settling || loud || this.taps.length > 0 || pull > 0.01 || scan > 0.01 || (since !== null && since < 1.8)) return "full";
    return hum > 0.01 ? "slow" : "rest";
  }

  /** How loud the voice was, that many seconds ago. */
  private heard(ago: number): number {
    const back = Math.round(ago * HISTORY_HZ);
    return back >= HISTORY ? 0 : this.levels[(this.head - back + HISTORY) % HISTORY]!;
  }
}

/** Studs are finer when a long amount has to fit, so every figure keeps enough of them to be read. */
export function pitchFor(figure: number | null, width: number): number {
  const wide = clamp(width / 390, 0.86, 1.7);
  const usual = 6.5 * wide;
  if (figure === null) return Math.round(usual * 2) / 2;
  return Math.round(clamp(figure / 21, 3.75, usual) * 2) / 2;
}

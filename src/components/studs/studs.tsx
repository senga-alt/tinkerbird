"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { FALL_MS, pitchFor, StudField, type Box, type Mood } from "@/lib/studs/field";
import { createPainter, type Painter, type Palette } from "@/lib/studs/paint";
import { cover, type Sign } from "@/lib/studs/raster";
import css from "./studs.module.css";

const TURN_MS = 260;
/** Once nobody has touched it for a while and it only listens, half the frames are enough, and the phone stays cool all day. */
const SLOW_MS = 31;
const WATCHED_MS = 60_000;
/** A frame slower than this is one too many for a phone that could do 60 a second, and for one held to 30 to save its battery. */
const LATE_MS = 22, LATE_HELD_MS = 42;
const MOST_PIXELS = 2_600_000;
/** While the page is being scrolled, the surface holds still and the phone's graphics are left to the scrolling. */
const SCROLL_MS = 140;
const STIRS = ["pointerdown", "keydown", "scroll"] as const;

export type StudsProps = {
  /** Changes whenever the screen shows something new, so its parts are measured again. */
  scene: string;
  ground: string;
  mood: Mood;
  figure: string | null;
  sign: Sign | null;
  part: number;
  /** The payment that has just landed, if the screen shows one. A second one lands again. */
  landing: string | null;
  /** How loud the counter's voice is at this moment, 0 to 1. */
  level?: () => number;
};

/** The size of `host` as it is laid out, or as it is on screen. They differ where it stands tilted inside a picture. */
const sizeOf = (host: HTMLElement) => ("shown" in host.dataset ? { width: host.offsetWidth, height: host.offsetHeight } : host.getBoundingClientRect());
/** Where `el` is inside `host`, measured the same way. */
const boxIn = (host: HTMLElement, el: HTMLElement): Box => {
  if ("shown" in host.dataset) {
    let x = 0, y = 0;
    for (let at: HTMLElement | null = el; at && at !== host; at = at.offsetParent as HTMLElement | null) { x += at.offsetLeft; y += at.offsetTop; }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight };
  }
  const frame = host.getBoundingClientRect(), r = el.getBoundingClientRect();
  return { x: r.left - frame.left, y: r.top - frame.top, w: r.width, h: r.height };
};

const LANDED: Record<string, true> = { paid: true };
const readPalette = (host: HTMLElement, ground: string): Palette => {
  const style = getComputedStyle(host);
  const read = (part: string) => style.getPropertyValue(`--stud-${ground}-${part}`).trim();
  return { top: read("top"), bottom: read("bottom"), stud: read("stud"), wave: read("wave"), mark: read("mark"), depth: Number(read("depth") || 1) };
};

/** Runs one surface inside `host`. It looks for its parts by `data-stud`: region, figure, hub, clear. */
class Surface {
  private readonly field = new StudField();
  private canvas: HTMLCanvasElement;
  private painter: Painter | null;
  private props: StudsProps | null = null;
  private hub = { x: 0, y: 0 };
  private pitch = 6.5;
  private from: Palette | null = null;
  private to: Palette | null = null;
  private turnedAt = 0;
  private landing = 0;
  private request = 0;
  private last = 0;
  private slow = 0;
  private density = 1;
  private late = 0;
  /** Good frames in a row, and how many it takes to get the sharpness back. Doubled each time it had to go again. */
  private good = 0;
  private trust = 600;
  private turn = 1;
  /** The usual time between frames, and what it was before the last time pixels were given up to improve it. */
  private usual = 16;
  private trial: { usual: number; frames: number } | null = null;
  /** Fewer pixels didn't help, so something else sets the speed, such as a battery saver. */
  private held = false;
  private watchedUntil = 0;
  private scrolledUntil = 0;
  private seen = true;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly watch = new ResizeObserver(() => this.measure(true));
  // A page can have several surfaces. Only one that is really on screen is worth drawing.
  private readonly look = new IntersectionObserver(([entry]) => { this.seen = entry!.isIntersecting; this.wake(); }, { rootMargin: "-1px" });

  constructor(private readonly host: HTMLElement, private readonly place: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.painter = createPainter(this.canvas);
    if (!this.painter) return;
    place.append(this.canvas);
    host.dataset.studs = "on";
    this.watch.observe(host);
    this.look.observe(host);
    for (const kind of STIRS) document.addEventListener(kind, this.stir, { passive: true, capture: true });
    this.stir();
    host.addEventListener("pointerdown", this.touch);
    this.canvas.addEventListener("webglcontextlost", this.lost);
    document.addEventListener("visibilitychange", this.wake);
    void document.fonts.ready.then(() => this.measure(true));
  }

  show(props: StudsProps): void {
    const before = this.props;
    this.props = props;
    if (before?.scene !== props.scene) this.stir();
    this.field.calm = this.calm.matches;
    this.field.mood = props.mood;
    if (!before || before.ground !== props.ground || before.landing !== props.landing) {
      clearTimeout(this.landing);
      this.to = readPalette(this.host, props.ground);
      if (LANDED[props.ground] && props.landing) {
        // Green spreads from where the object touches down, over whatever was there while it was checked.
        this.from = readPalette(this.host, "checking");
        this.turnedAt = Infinity;
        this.field.lift();
        this.landing = window.setTimeout(() => { this.field.land(); this.wake(); }, this.field.calm ? 0 : FALL_MS);
      } else {
        this.field.lift();
        this.from = before ? readPalette(this.host, before.ground) : this.to;
        this.turnedAt = performance.now();
      }
    }
    this.measure(!before);
  }

  /** Reads where the words, the picture and the figure are, and fits the studs around them. */
  private measure(now: boolean): void {
    const { props, host } = this;
    if (!props || !this.painter) return;
    const frame = sizeOf(host);
    if (frame.width === 0) return;
    const boxOf = (el: HTMLElement) => boxIn(host, el);
    const find = (name: string) => [...host.querySelectorAll<HTMLElement>(`[data-stud="${name}"]`)];
    const figureEl = props.figure === null ? undefined : find("figure")[0];
    const figure = figureEl ? { el: figureEl, style: getComputedStyle(figureEl), box: boxOf(figureEl) } : null;
    const stage = find("hub")[0];
    const hub = stage ? boxOf(stage) : { x: 0, y: 0, w: frame.width, h: frame.height };
    const region = find("region")[0];
    this.hub = { x: hub.x + hub.w / 2, y: hub.y + hub.h / 2 };
    this.pitch = pitchFor(figure ? Number.parseFloat(figure.style.fontSize) : null, Math.min(frame.width, frame.height * 1.2));
    const changed = this.field.arrange({ width: frame.width, height: frame.height, pitch: this.pitch, region: region ? boxOf(region) : hub, clear: find("clear").map(boxOf), hub: this.hub });

    let raised: Parameters<typeof cover>[2] = null;
    if (figure) {
      // Figures stand 0.68 of the type size tall, in the middle of their line.
      const tall = Number.parseFloat(figure.style.fontSize) * 0.68;
      raised = { text: props.figure!, box: { ...figure.box, y: figure.box.y + (figure.box.h - tall) / 2, h: tall }, family: figure.style.fontFamily, weight: figure.style.fontWeight };
    }
    this.field.raise(cover(this.field, this.pitch, raised, props.sign ? { sign: props.sign, part: props.part, box: hub } : null), now || changed || this.field.calm);
    this.fit(frame.width, frame.height);
    this.wake();
  }

  private fit(width: number, height: number): void {
    const most = Math.sqrt(MOST_PIXELS / (width * height));
    const density = Math.max(1, Math.min(devicePixelRatio || 1, 2, most) * 0.8 ** this.slow);
    if (density === this.density && this.canvas.width === Math.round(width * density) && this.canvas.height === Math.round(height * density)) return;
    this.density = density;
    this.painter?.size(width, height, density);
    // Resizing wipes the canvas. Draw at once, or the amount is gone for a frame.
    this.draw();
  }

  private draw(): void {
    const { from, to } = this;
    if (from && to) this.painter?.draw(this.field, { hub: this.hub, pitch: this.pitch, spread: this.field.spread, turn: this.turn, from, to });
  }

  private readonly touch = (event: PointerEvent): void => {
    const frame = this.host.getBoundingClientRect();
    this.field.tap(event.clientX - frame.left, event.clientY - frame.top, event.target instanceof Element && event.target.closest("button") ? 1 : 0.7);
    this.wake();
  };

  private readonly stir = (event?: Event): void => {
    const now = performance.now();
    this.watchedUntil = now + WATCHED_MS;
    if (event?.type === "scroll") this.scrolledUntil = now + SCROLL_MS;
  };

  private readonly lost = (event: Event): void => {
    // The phone took the drawing away, often after hours in the background. Start again with a new one.
    event.preventDefault();
    cancelAnimationFrame(this.request);
    this.request = 0;
    const old = this.canvas;
    old.removeEventListener("webglcontextlost", this.lost);
    this.canvas = document.createElement("canvas");
    this.painter = createPainter(this.canvas);
    old.remove();
    if (!this.painter) { delete this.host.dataset.studs; return; }
    this.place.append(this.canvas);
    this.canvas.addEventListener("webglcontextlost", this.lost);
    this.density = 0;
    this.measure(true);
  };

  private readonly wake = (): void => {
    if (this.request || !this.painter || !this.seen || document.visibilityState === "hidden") return;
    this.last = 0;
    this.request = requestAnimationFrame(this.frame);
  };

  private readonly frame = (now: number): void => {
    const gap = this.last ? now - this.last : 16;
    const { props, from, to } = this;
    if (!props || !from || !to || !this.painter || !this.seen) { this.request = 0; return; }
    const turn = this.turnedAt === Infinity ? 0 : this.field.calm ? 1 : Math.min(1, Math.max(0, (now - this.turnedAt) / TURN_MS));
    // `last` starts over, so everything carries on from where it stopped.
    if (turn === 1 && now < this.scrolledUntil) { this.last = 0; this.request = requestAnimationFrame(this.frame); return; }
    const only = this.pace === "slow" && turn === 1 && now > this.watchedUntil;
    if (only && this.last && gap < SLOW_MS) { this.request = requestAnimationFrame(this.frame); return; }
    this.last = now;
    this.pace = this.field.step(gap / 1000, props.level?.() ?? 0);
    this.turn = turn;
    this.draw();
    // A phone that can't keep up gets fewer pixels, never slower news.
    if (!only) {
      const late = gap > (this.held ? LATE_HELD_MS : LATE_MS);
      this.usual += (Math.min(gap, 100) - this.usual) * 0.08;
      this.late = late ? this.late + 1 : Math.max(0, this.late - 0.25);
      this.good = late ? 0 : this.good + 1;
      let change = this.late > 24 && this.slow < 3 ? 1 : this.good > this.trust && this.slow > 0 ? -1 : 0;
      if (this.trial && ++this.trial.frames > 45) {
        if (this.usual > this.trial.usual * 0.85) { this.held = true; change = -1; }
        this.trial = null;
      } else if (this.trial) change = 0;
      else if (change > 0 && !this.held) this.trial = { usual: this.usual, frames: 0 };
      if (change) {
        this.late = this.good = 0;
        this.slow += change;
        if (change > 0) this.trust *= 2;
        const { width, height } = sizeOf(this.host);
        this.fit(width, height);
      }
    }
    this.request = this.pace !== "rest" || turn < 1 && this.turnedAt !== Infinity ? requestAnimationFrame(this.frame) : 0;
  };
  private pace: "rest" | "slow" | "full" = "full";

  end(): void {
    cancelAnimationFrame(this.request);
    clearTimeout(this.landing);
    this.watch.disconnect();
    this.look.disconnect();
    for (const kind of STIRS) document.removeEventListener(kind, this.stir, { capture: true });
    this.host.removeEventListener("pointerdown", this.touch);
    document.removeEventListener("visibilitychange", this.wake);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.remove();
    this.painter?.end();
    this.painter = null;
    delete this.host.dataset.studs;
  }
}

/** The living surface behind a screen. Decoration for the eye only: every word on it is also real text. */
export function Studs(props: StudsProps) {
  const place = useRef<HTMLDivElement>(null);
  const surface = useRef<Surface | null>(null);
  const latest = useRef(props);

  useLayoutEffect(() => {
    latest.current = props;
    surface.current?.show(props);
  });
  useLayoutEffect(() => {
    const at = place.current;
    if (!at?.parentElement) return;
    const made = new Surface(at.parentElement, at);
    surface.current = made;
    made.show(latest.current);
    return () => { made.end(); surface.current = null; };
  }, []);
  useEffect(() => {
    const change = () => surface.current?.show(latest.current);
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    calm.addEventListener("change", change);
    return () => calm.removeEventListener("change", change);
  }, []);

  return <div ref={place} className={css.surface} aria-hidden="true" />;
}

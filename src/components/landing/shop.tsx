"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { tilt, type Corners } from "@/lib/tilt";
import css from "./shop.module.css";
import type { Moment, Shown, ShopScreen } from "./shop-screen";
import tallOpenLarge from "./shop/tall-open-1600.webp";
import tallOpen from "./shop/tall-open-900.webp";
import tallPaidLarge from "./shop/tall-paid-1600.webp";
import tallPaid from "./shop/tall-paid-900.webp";
import tallStill from "./shop/tall-still.webp";
import wideOpen from "./shop/wide-open-1440.webp";
import wideOpenLarge from "./shop/wide-open-2560.webp";
import widePaid from "./shop/wide-paid-1440.webp";
import widePaidLarge from "./shop/wide-paid-2560.webp";
import wideStill from "./shop/wide-still.webp";

/** The same line as in shop.module.css. */
const WIDE = "(min-width: 640px) and (min-aspect-ratio: 5/4)";
const PHONE = { width: 400, height: 868 };
/** Where the phone's screen is in each picture, as parts of its width and height. It came out of the drawing program with them. */
const ROOMS = {
  wide: { ratio: 0.625, corners: [[0.6455174, 0.1286126], [0.8472621, 0.1187636], [0.8304392, 0.8392775], [0.6189932, 0.8044564]] },
  tall: { ratio: 1, corners: [[0.3913931, 0.2298656], [0.6208794, 0.2292628], [0.6218545, 0.7343368], [0.381866, 0.7320802]] },
} satisfies Record<string, { ratio: number; corners: Corners }>;
const place = (room: keyof typeof ROOMS) => tilt(PHONE.width, PHONE.height, ROOMS[room].corners.map(([x, y]) => [x! * 1000, y! * 1000 * ROOMS[room].ratio] as const));
const MATRIX = { wide: place("wide"), tall: place("tall") };

const set = (...files: { src: string; width: number }[]) => files.map(({ src, width }) => `${src} ${width}w`).join(", ");
/** The room without its phone's screen: that part of each picture is a hole. */
const OPEN = { wide: set(wideOpen, wideOpenLarge), tall: set(tallOpen, tallOpenLarge) };
/** The same, in the light of a paid screen. */
const PAID = { wide: set(widePaid, widePaidLarge), tall: set(tallPaid, tallPaidLarge) };

function Room({ files, className, on, first }: { files: typeof OPEN; className?: string; on?: boolean; first?: boolean }) {
  return (
    <picture className={className} data-on={on || undefined}>
      <source media={WIDE} srcSet={files.wide} sizes="max(160vh, 80vw)" />
      <img srcSet={files.tall} sizes="max(100vw, 85vh)" alt="" fetchPriority={first ? "high" : "low"} decoding={first ? "sync" : "async"} />
    </picture>
  );
}

/**
 * A shop's table with a counter standing on it. The room is a picture. The screen is the real counter, running, seen
 * through a hole in that picture, so nothing has to be clipped while it moves.
 */
export function Shop({ moment, paid, hushed, level }: { moment: Moment; paid: Shown | null; /** The room goes quiet while it checks. */ hushed: boolean; level: () => number }) {
  const scene = useRef<HTMLDivElement>(null), glow = useRef<HTMLElement>(null);
  const [glass, setGlass] = useState<string | null>(null);
  const [Screen, setScreen] = useState<typeof ShopScreen | null>(null);
  const lit = moment === "heard";

  // The picture is drawn first. The counter starts a moment later, over a still of itself.
  useEffect(() => {
    const at = scene.current!, wide = matchMedia(WIDE);
    let watch: ResizeObserver | undefined;
    const start = setTimeout(() => {
      watch = new ResizeObserver(() => setGlass(`scale(${at.offsetWidth / 1000}) ${MATRIX[wide.matches ? "wide" : "tall"]}`));
      watch.observe(at);
    }, 250);
    return () => { clearTimeout(start); watch?.disconnect(); };
  }, []);

  // A bad connection may lose the counter's file. The page stands without it, and every new moment asks for it again.
  const started = glass !== null, missing = Screen === null;
  useEffect(() => {
    if (!started || !missing) return;
    let over = false;
    import("./shop-screen").then((file) => over || setScreen(() => file.ShopScreen), () => {});
    return () => { over = true; };
  }, [started, missing, moment]);

  // The light on the table swells with the voice.
  useEffect(() => {
    const at = glow.current;
    if (!lit || !at || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let request = 0, seen = 0;
    const until = performance.now() + 8000;
    const step = (now: number) => {
      seen += (level() - seen) * 0.3;
      at.style.opacity = seen.toFixed(3);
      if (now < until) request = requestAnimationFrame(step); else at.style.opacity = "0";
    };
    request = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(request); at.style.opacity = "0"; };
  }, [lit, level]);

  return (
    <div className={css.stage} aria-hidden="true" inert>
      <div ref={scene} className={css.scene}>
        <picture className={css.still} hidden={missing && moment !== "waiting"}>
          <source media={WIDE} srcSet={wideStill.src} /><img src={tallStill.src} alt="" fetchPriority="high" />
        </picture>
        {glass && Screen && <div className={css.glass} style={{ ...PHONE, transform: glass, "--counter-height": `${PHONE.height}px` } as CSSProperties}><Screen moment={moment} paid={paid} level={level} /></div>}
        <Room first files={OPEN} />
        {glass && <Room className={css.paid} on={lit} files={PAID} />}
        <i ref={glow} className={css.glow} />
        {lit && <i key={paid?.tag} className={css.wave} />}
        <i className={css.hush} data-on={hushed || undefined} />
      </div>
    </div>
  );
}

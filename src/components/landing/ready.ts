import { useEffect, useState, type RefObject } from "react";

/**
 * When to make a surface of studs. Making one stops a phone's graphics for a moment, so each is made once, a little after
 * the page has opened and before anybody has scrolled to it, and then kept. It rests while it is off screen.
 */
export function useReady(ref: RefObject<HTMLElement | null>, afterMs: number): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready || !ref.current) return;
    const make = () => setReady(true);
    // Somebody who scrolls at once gets it as they arrive.
    const watch = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) make(); });
    watch.observe(ref.current);
    const timer = setTimeout(make, afterMs);
    return () => { watch.disconnect(); clearTimeout(timer); };
  }, [ref, afterMs, ready]);
  return ready;
}

import { useEffect, useState, type RefObject } from "react";

/** Whether an element is on screen, or nearly. Each surface of studs is only drawn while somebody can see it. */
export function useInView(ref: RefObject<HTMLElement | null>, margin = "15%"): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { rootMargin: margin });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [ref, margin]);
  return seen;
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import css from "./counter.module.css";

/** A list that scrolls inside the screen and fades out where there is more. `count` tells it to look again. */
export function RowList({ count, children }: { count: number; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState(false);
  const look = useCallback(() => { const el = list.current; if (el) setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 8); }, []);
  useEffect(() => {
    look();
    const watch = new ResizeObserver(look);
    if (list.current) watch.observe(list.current);
    return () => watch.disconnect();
  }, [look, count]);
  return <ul ref={list} className={css.rows} data-more={more || undefined} onScroll={look}>{children}</ul>;
}

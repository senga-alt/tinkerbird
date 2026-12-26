"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CounterBoard, type Now } from "@/components/counter/counter-app";
import { Mark } from "@/components/mark";
import { failed, STARTING, type State } from "@/lib/counter/view";
import { guide, type Way } from "@/lib/demo/guide";
import type { Practice } from "@/lib/demo/practice";
import css from "./try.module.css";

const silent = () => 0;

/** A whole sale on one device: the counter's own screen, and beside it what the customer would do. */
export function TryApp() {
  const [running, setRunning] = useState<Practice | null>(null);
  const [before, setBefore] = useState(STARTING);
  const [live, setLive] = useState<Now | null>(null);
  const [state, setState] = useState<State>("connecting");
  /** From the press until the counter has noticed, so one press is one payment. */
  const [sending, setSending] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    let over = false;
    let made: Practice | undefined;
    void import("@/lib/demo/practice").then(({ practise }) => practise()).then((practice) => {
      made = practice;
      if (over) return practice.close();
      const read = () => setLive({ snapshot: practice.session.getSnapshot(), at: Date.now() });
      practice.session.subscribe(read);
      read();
      // Scanned with a real phone, the code opens this page there. It never opens a payment.
      setCode(`${location.origin}/try`);
      setRunning(practice);
    }).catch(() => over || setBefore(failed("Check the internet, and that this browser isn’t in private mode. Then try again.")));
    return () => { over = true; made?.close(); };
  }, []);
  const look = useCallback(() => setLive((was) => was && { ...was, at: Date.now() }), []);

  const now = live?.snapshot, sale = now?.sales.find((one) => one.id === now.saleId);
  const { say, hint, ways } = guide(state, { sold: Boolean(now?.sales.some((one) => one.paidAt !== null)), owing: Boolean(sale && now?.payments.some((one) => one.saleId === sale.id)) });
  const go = (way: Way) => {
    if (!running || way.do === "real") return;
    if (way.do === "plug" || way.do === "unplug") return running.unplug(way.do === "unplug");
    setSending(true);
    void running.pay(way.do).finally(() => setSending(false));
  };

  return (
    <div className={css.page}>
      <div className={css.phone}>
        <CounterBoard before={before} live={live} session={running?.session ?? null} look={look} level={running?.level ?? silent} practice={{ code, tell: setState }} />
      </div>
      <aside className={css.side} aria-label="Practice">
        <div className={css.top}><Link href="/" className={css.home} aria-label="Tinkerbird"><Mark /><span>Tinkerbird</span></Link><p className={css.tag}>Practice. No real money.</p></div>
        <div className={css.words} aria-live="polite">
          <p className={css.say}>{say}</p>
          <p className={css.hint}>{hint}</p>
        </div>
        <div className={css.ways}>
          {ways.map((way) => way.do === "real"
            ? <Link key={way.do} href="/owner" className={css.main}>{way.label}</Link>
            : <button key={way.do} type="button" className={way.main ? css.main : css.other} disabled={sending} onClick={() => go(way)}>{way.label}</button>)}
        </div>
      </aside>
    </div>
  );
}

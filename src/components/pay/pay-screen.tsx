"use client";

import { useEffect, useRef } from "react";
import type { Action, View } from "@/lib/pay/view";
import { Layer } from "@/components/counter/layer";
import base from "@/components/counter/counter.module.css";
import { Mark } from "@/components/mark";
import { Studs } from "@/components/studs/studs";
import css from "./pay.module.css";

const ems = (text: string) => [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.49 : 0.25), 0);
/** Taps this soon after the screen changed were meant for the screen before it. */
const SETTLE_MS = 350;

export function PayScreen({ view, counter, onAction }: { view: View; counter: string | null; onAction: (action: Action) => void }) {
  const { key, amount, word, object } = view;
  const main = useRef<HTMLElement>(null);
  const heldUntil = useRef(0);
  useEffect(() => {
    heldUntil.current = performance.now() + SETTLE_MS;
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [key]);

  const act = (action: Action, at: number) => { if (at >= heldUntil.current) onAction(action); };
  const link = (action: Action) => (action.do === "go" ? action.to : null);
  const list = view.picks.length > 0;
  const said = [view.headline, view.message, view.detail].filter(Boolean).join(" ");

  return (
    <div className={`${base.shell} ${css.shell}`} data-hold={view.moving || undefined} data-ground={view.moving ? "checking" : amount ? "listening" : "asleep"} data-state={key} data-stage={list ? "list" : "object"}>
      <Studs scene={key} ground={view.moving ? "checking" : amount ? "listening" : "asleep"} mood={view.moving ? "checking" : key === "opening" ? "starting" : "still"} figure={amount} sign={view.sign} part={0.4} landing={null} />
      <main ref={main} tabIndex={-1} className={base.screen} aria-label={counter ? `Pay ${counter}, ${view.status}` : view.status}>
        <div className={base.region} data-stud="region" aria-hidden="true" />
        <header className={base.head} data-stud="clear">
          <Mark className={base.mark} />
          <h1>{counter ? `To ${counter}` : "Payment"}</h1>
          <p>{view.status}</p>
        </header>

        {amount !== null && (
          <div className={base.amount} data-long={amount.length > 5 || undefined} style={{ "--ems": ems(amount) } as React.CSSProperties}>
            <span data-stud="figure">{amount}</span><small data-stud="clear">USDT</small>
          </div>
        )}

        <div className={base.stage} data-stud="hub">
          {word && object && (
            <div className={css.object} data-object={object}>
              <Layer word={word} layer="near" className={`${base.layer} ${css.far}`} />
              <Layer word={word} layer="landed" className={`${base.layer} ${css.under}`} />
              <Layer word={word} layer="object" className={`${base.layer} ${css.thing}`} />
            </div>
          )}
        </div>

        <div className={`${base.words} ${css.words}`} data-stud="clear">
          {word && !view.headline && <p className={base.word}>{word}</p>}
          {view.headline && <h2 className={base.headline}>{view.headline}</h2>}
          {view.message && <p className={base.message}>{view.message}</p>}
          {view.detail && <p className={base.detail}>{view.detail}</p>}
          {list && (
            <ul className={css.picks}>
              {view.picks.map(({ id, name, action }) => (
                <li key={id}>
                  {link(action)
                    ? <a href={link(action)!} rel="noreferrer">{name}<Arrow /></a>
                    : <button type="button" onClick={(event) => act(action, event.timeStamp)}>{name}<Arrow /></button>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={`${base.buttons} ${css.buttons}`} data-stud="clear">
          {view.buttons.map(({ label, action, main }) => link(action)
            ? <a key={label} className={`${main ? base.main : base.other} ${css.link}`} href={link(action)!} target={link(action)!.startsWith("/") ? undefined : "_blank"} rel="noreferrer">{label}</a>
            : <button key={label} type="button" className={main ? base.main : base.other} onClick={(event) => act(action, event.timeStamp)}>{label}</button>)}
        </div>
      </main>
      <p className={base.hidden} role="status">{said}</p>
    </div>
  );
}

const Arrow = () => <svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 2l8 8-8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

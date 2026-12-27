"use client";

import { Fragment, useEffect, useMemo, useRef } from "react";
import { encode } from "uqr";
import type { Action, Button, Row, State, View } from "@/lib/counter/view";
import type { Mood } from "@/lib/studs/field";
import { Studs } from "@/components/studs/studs";
import { Mark } from "@/components/mark";
import { Layer } from "./layer";
import { RowList } from "./row-list";
import css from "./counter.module.css";

/** Taps this soon after the screen changed by itself were meant for the screen before it. */
const SETTLE_MS = 700;
/** After a tap the next screen is expected, so only the second half of a double tap is held back. */
const DOUBLE_MS = 350;

/** The surface only moves by itself while the counter is really listening or checking. */
const MOODS: Partial<Record<State, Mood>> = { connecting: "starting", ready: "listening", waiting: "listening", cancelling: "listening", home: "listening", checking: "checking", stuck: "checking" };
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"] as const;

/** Rough width of a figure in ems, so the largest size that fits can be worked out in CSS. */
const ems = (text: string) => [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.49 : 0.25), 0);

function Code({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: 0 });
    return { size, path: data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("") };
  }, [text]);
  return (
    <svg className={css.code} viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="Payment code for the customer to scan" shapeRendering="crispEdges">
      <path d={path} fill="var(--color-ink)" />
    </svg>
  );
}

function Rows({ rows, onAction }: { rows: Row[]; onAction: (action: Action, at: number) => void }) {
  return (
  <RowList count={rows.length}>
    {rows.map((row) => {
      const inside = (
        <>
          <span className={css.well} data-paid={(row.word && !row.action) || undefined}>{row.word && !row.action && <Layer word={row.word} layer="small" />}</span>
          <span><b>{row.label}</b><small>{row.note}</small></span>
          <b className={css.rowAmount}>{row.amount}</b>
        </>
      );
      const { action } = row;
      return <li key={row.id}>{action ? <button type="button" onClick={(event) => onAction(action, event.timeStamp)}>{inside}</button> : <div>{inside}</div>}</li>;
    })}
  </RowList>
  );
}

export type CounterScreenProps = { view: View; counter: string; code: string | null; onAction: (action: Action) => void; onKey: (key: string) => void; onSound: () => void; level?: () => number;
  /** Only to be looked at, inside a picture on another page. It leaves that page's focus, headings, colour and screen reader alone. */
  shown?: boolean };

export function CounterScreen({ view, counter, code, onAction, onKey, onSound, level, shown = false }: CounterScreenProps) {
  const { state, ground, amount, word, tag } = view;
  const Main = shown ? "div" : "main", Name = shown ? "b" : "h1", Headline = shown ? "p" : "h2";
  const main = useRef<HTMLDivElement>(null);
  const heldUntil = useRef(0);
  const tapped = useRef(false);

  useEffect(() => {
    // A change nobody asked for must not turn a tap on "Cancel" into a tap on "Done".
    heldUntil.current = performance.now() + (tapped.current ? DOUBLE_MS : SETTLE_MS);
    tapped.current = false;
    if (!shown && document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [state, word, tag, shown]);

  useEffect(() => {
    if (shown) return;
    const top = getComputedStyle(document.documentElement).getPropertyValue(`--stud-${ground}-top`).trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", top);
  }, [ground, shown]);

  const act = (action: Action, at: number) => {
    if (at < heldUntil.current) return;
    tapped.current = true;
    onAction(action);
  };

  // What isn't paid is said before any amount, by the voice and to a screen reader alike.
  const refused = state === "short" || state === "foreign";
  const spoken = [refused && view.headline, state === "heard" ? `Heard. ${amount} USDT. ${word}.` : [amount && `${amount} USDT.`, word && `${word}.`].filter(Boolean).join(" "), !refused && view.headline, view.message, view.detail].filter(Boolean).join(" ");
  const urgent = ["heard", "short", "extra", "late", "loose", "foreign", "deaf"].includes(state);

  return (
    <div className={css.shell} data-hold={(ground !== "asleep" && !shown) || undefined} data-shown={shown || undefined} data-ground={ground} data-state={state} data-stage={view.stage} data-deaf={view.deaf || undefined}>
      <Studs scene={state} ground={ground} mood={MOODS[state] ?? "still"} figure={amount} sign={view.sign} part={view.part ?? 0} landing={state === "heard" ? tag : null} level={level} />
      <Main ref={main} tabIndex={shown ? undefined : -1} className={css.screen} aria-label={`${counter}, ${view.status}`}>
        <div className={css.region} data-stud="region" aria-hidden="true" />
        <header className={css.head} data-stud="clear">
          <Mark className={css.mark} /><Name>{counter}</Name>
          {view.mute && <button type="button" className={css.muted} onClick={onSound}>Sound off</button>}
          <p>{view.status}{view.more > 0 && ` · ${view.more} more`}</p>
        </header>

        {amount !== null && (
          <div className={css.amount} data-quiet={view.quiet || undefined} data-long={amount.length > 5 || undefined} style={{ "--ems": ems(amount) } as React.CSSProperties}>
            <span data-stud="figure">{amount}</span><small data-stud="clear">USDT</small>
          </div>
        )}

        <div className={css.stage} data-stage={view.stage} data-stud="hub">
          {view.stage === "code" && code && <Code text={code} />}
          {view.stage === "near" && word && <Layer word={word} layer="near" className={`${css.layer} ${css.above}`} />}
          {view.stage === "object" && word && (
            <Fragment key={tag}>
              <Layer word={word} layer="near" className={`${css.layer} ${css.closing}`} />
              <Layer word={word} layer="landed" className={`${css.layer} ${css.landed}`} />
              <Layer word={word} layer="object" className={`${css.layer} ${css.object}`} />
            </Fragment>
          )}
          {view.stage === "keypad" && (
            <div className={css.keypad} role="group" aria-label="Amount">
              {KEYS.map((key) => (
                <button key={key} type="button" onClick={() => onKey(key)} aria-label={key === "back" ? "Delete" : key === "." ? "Point" : key}>
                  {key === "back" ? <svg viewBox="0 0 28 20" aria-hidden="true"><path d="M9 1.5h15a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H9L1.5 10zM13.5 6.5l7 7M20.5 6.5l-7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg> : key}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={css.words} data-stud="clear">
          {word && !view.headline && <p className={css.word}>{word}</p>}
          {word && view.headline && <p className={css.tag}>{word}</p>}
          {view.headline && <Headline className={css.headline}>{view.headline}</Headline>}
          {view.message && <p className={css.message}>{view.message}</p>}
          {view.detail && <p className={css.detail}>{view.detail}</p>}
          {view.stage === "list" && view.rows.length > 0 && <Rows rows={view.rows} onAction={act} />}
        </div>
        <div className={css.buttons} data-stud="clear">{view.buttons.map((button: Button) => (
          <button key={button.label} type="button" className={button.main ? css.main : css.other} disabled={button.off} onClick={(event) => act(button.action, event.timeStamp)}>
            {button.label}
          </button>
        ))}</div>
      </Main>
      {!shown && <p className={css.hidden} role="status" aria-live={urgent ? "assertive" : "polite"}>{state === "entry" ? "" : spoken}</p>}
    </div>
  );
}

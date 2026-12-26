"use client";

import { useEffect, useRef } from "react";
import { encode } from "uqr";
import base from "@/components/counter/counter.module.css";
import { Layer } from "@/components/counter/layer";
import { RowList } from "@/components/counter/row-list";
import { Mark } from "@/components/mark";
import { Studs } from "@/components/studs/studs";
import type { Action, Field, Lying, Row, View } from "@/lib/owner/view";
import css from "./owner.module.css";

const ems = (text: string) => [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.49 : 0.25), 0);
/** Taps this soon after the screen changed were meant for the screen before it. */
const SETTLE_MS = 350;

export type OwnerScreenProps = { view: View; code: string | null; typed: string; onType: (text: string) => void; onAction: (action: Action) => void };

export function OwnerScreen({ view, code, typed, onType, onAction }: OwnerScreenProps) {
  const { key, amount, tray, ground } = view;
  const main = useRef<HTMLElement>(null), heldUntil = useRef(0);
  useEffect(() => {
    heldUntil.current = performance.now() + SETTLE_MS;
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [key]);
  const act = (action: Action, at: number) => { if (at >= heldUntil.current) onAction(action); };
  const press = view.buttons.find((button) => button.main && !button.off);
  const stage = view.rows.length ? (tray && !view.aside ? "home" : "list") : view.field || view.words || view.picks.length ? "form" : "object";
  const mood = ground === "checking" ? "checking" : key === "home" && view.status === "Listening" ? "listening" : key === "opening" || view.status.startsWith("Look") ? "starting" : "still";

  return (
    <div className={`${base.shell} ${css.shell}`} data-hold={ground === "checking" || undefined} data-ground={ground} data-state={key} data-stage={stage === "home" || stage === "list" ? "list" : "object"} data-owner={stage} data-check={view.picks.length > 1 || undefined} data-beside={view.words !== null || view.picks.length > 1 || undefined} data-live={key === "home" || ground === "checking" || undefined}>
      <Studs scene={`${key}:${tray?.length ?? 0}:${view.rows.length}`} ground={ground} mood={mood} figure={amount} sign={view.sign} part={0} landing={null} />
      <main ref={main} tabIndex={-1} className={base.screen} aria-label={`Your shop, ${view.status}`}>
        <div className={base.region} data-stud="region" aria-hidden="true" />
        <header className={base.head} data-stud="clear"><Mark className={base.mark} /><h1>Your shop</h1><p>{view.status}</p></header>
        {amount !== null && (
          <div className={base.amount} data-long={amount.length > 5 || undefined} style={{ "--ems": ems(amount) } as React.CSSProperties}>
            <span data-stud="figure">{amount}</span>{!view.count && <small data-stud="clear">USDT</small>}
          </div>
        )}
        <div className={base.stage} data-stud="hub">
          {view.code && code && <Code text={code} />}
          {tray && <Tray lying={tray} state={view.trayState} />}
        </div>
        <form className={`${base.words} ${css.words}`} data-stud="clear" onSubmit={(event) => { event.preventDefault(); if (press) onAction(press.action); }}>
          {view.headline && <h2 className={base.headline}>{view.headline}</h2>}
          {view.message && <p className={base.message}>{view.message}</p>}
          {view.detail && <p className={base.detail}>{view.detail}</p>}
          {view.field && <Entry key={view.field.kind} field={view.field} value={typed} wrong={view.wrong !== null} onType={onType} />}
          {view.wrong && <p className={css.wrong} role="alert">{view.wrong}</p>}
          {view.words && <ol className={css.phrase} data-stud="clear">{view.words.map((word, i) => <li key={i}>{word}</li>)}</ol>}
          {view.picks.length > 0 && (
            <div className={`${base.buttons} ${css.picks}`} data-one={view.picks.length === 1 || undefined} data-stud="clear">
              {view.picks.map(({ label, action }) => <button key={label} type="button" className={base.other} onClick={(event) => act(action, event.timeStamp)}>{label}</button>)}
            </div>
          )}
          {view.rows.length > 0 && <RowList count={view.rows.length}>{view.rows.map((row) => <Line key={row.id} row={row} onAction={act} />)}</RowList>}
        </form>
        <div className={`${base.buttons} ${css.buttons}`} data-stud="clear">
          {view.buttons.map(({ label, action, main, off }) => action.do === "link"
            ? <a key={label} className={`${base.other} ${css.link}`} href={action.to} target="_blank" rel="noreferrer">{label}</a>
            : <button key={label} type="button" className={main ? base.main : base.other} disabled={off} onClick={(event) => act(action, event.timeStamp)}>{label}</button>)}
        </div>
      </main>
      <p className={base.hidden} role="status">{[view.headline, view.message, view.detail].filter(Boolean).join(" ")}</p>
    </div>
  );
}

function Entry({ field, value, wrong, onType }: { field: Field; value: string; wrong: boolean; onType: (text: string) => void }) {
  const shared = { "aria-label": field.label, "aria-invalid": wrong || undefined, placeholder: field.hint, value, autoCapitalize: field.kind === "name" ? "sentences" : "none", autoCorrect: "off", spellCheck: false, autoComplete: "off", className: css.entry } as const;
  if (field.kind === "words") return <textarea {...shared} rows={4} onChange={(event) => onType(event.target.value)} />;
  return <input {...shared} type="text" data-kind={field.kind} maxLength={field.max} enterKeyHint="go" onChange={(event) => onType(event.target.value)} />;
}

const MARKS = {
  plus: "M12 5v14M5 12h14", home: "M12 4v11M7 10.5l5 5 5-5M5 20h14", stop: "M12 5v9M12 18.6v.1", hidden: "M5 19L19 5",
  who: "M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6M12 11.9v.2",
};

function Line({ row, onAction }: { row: Row; onAction: (action: Action, at: number) => void }) {
  const { action, mark } = row;
  const inside = (
    <>
      {mark ? <span className={css.mark} data-mark={mark}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={MARKS[mark]} fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" /></svg></span>
        : <span className={base.well} data-paid={row.word !== null || undefined}>{row.word && <Layer word={row.word} layer="small" />}</span>}
      <span><b>{row.label}</b><small>{row.note}</small></span>
      {row.amount && <b className={base.rowAmount}>{row.amount}</b>}
    </>
  );
  return <li>{action ? <button type="button" onClick={(event) => onAction(action, event.timeStamp)}>{inside}</button> : <div>{inside}</div>}</li>;
}

/** Turning each step by the golden angle spreads any number of things evenly, with the newest in the middle and on top. */
const TURN = 2.399963;
function place(i: number, n: number) {
  const out = n === 1 ? 0 : Math.sqrt((i + 0.35) / n), angle = i * TURN - 2.2;
  return { x: Math.cos(angle) * out * 37, y: Math.sin(angle) * out * 31, size: n === 1 ? 1 : n === 2 ? 0.74 : n <= 4 ? 0.62 : n <= 7 ? 0.52 : 0.44 };
}

/** What the counters took and the owner hasn't cashed out yet: each sale's own object, where it landed. */
function Tray({ lying, state }: { lying: Lying[]; state: View["trayState"] }) {
  return (
    <div className={css.tray} data-tray={state} aria-hidden="true">
      {lying.map(({ id, word }, i) => {
        const { x, y, size } = place(i, lying.length);
        return (
          <div key={id} className={css.thing} style={{ "--x": x, "--y": y, "--size": size, "--i": i, zIndex: lying.length - i } as React.CSSProperties}>
            {word ? <><Layer word={word} layer="landed" className={css.under} /><Layer word={word} layer="object" className={css.object} /></> : <span className={css.plain} />}
          </div>
        );
      })}
    </div>
  );
}

function Code({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: "M", border: 0 });
  return (
    <svg className={base.code} viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="The counter’s code, for the spare phone to scan" shapeRendering="crispEdges">
      <path d={data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("")} fill="var(--color-ink)" />
    </svg>
  );
}

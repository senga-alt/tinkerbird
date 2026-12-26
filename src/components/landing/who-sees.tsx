"use client";

import Image from "next/image";
import { useState } from "react";
import css from "./landing.module.css";

const PAYER = "0xA036…8b95";
type Viewer = { id: string; name: string; says: string; /** Null where they learn nothing. */ shop: string | null; word: string | null; spends: boolean };
/** What each of them learns from this one payment. Checked against the payment itself, not promised. */
const VIEWERS: Viewer[] = [
  { id: "public", name: "Everyone", says: "Someone paid someone.", shop: null, word: null, spends: false },
  { id: "counter", name: "The counter", says: "Ukulele is paid.", shop: "Front counter", word: "Ukulele", spends: false },
  { id: "owner", name: "You", says: "It’s mine to spend.", shop: "Front counter", word: "Ukulele", spends: true },
];

const SIZES = "(min-width: 900px) 44vw, 92vw";

/** One payment on the counter's own surface, drawn once because nothing on it moves, and who can tell what it was. */
export function WhoSees({ locked }: { locked: string }) {
  const [id, setId] = useState("public");
  const who = VIEWERS.find((one) => one.id === id)!, open = who.word !== null;
  const secret = (from: number) => <><span className={css.sr}>Locked</span><span aria-hidden="true">{locked.slice(from, from + 14)}…</span></>;
  return (
    <div className={css.who}>
      <fieldset className={css.viewers}>
        <legend className={css.sr}>The same payment, seen by</legend>
        {VIEWERS.map((one) => <label key={one.id}><input type="radio" name="viewer" value={one.id} checked={one.id === id} onChange={() => setId(one.id)} /><span>{one.name}</span></label>)}
      </fieldset>
      {/* Both are here from the start, so choosing one shows it at once. */}
      <div className={css.seen} aria-hidden="true">
        <Image src="/story/seen-locked.webp" width={1000} height={1060} alt="" sizes={SIZES} />
        <Image src="/story/seen-open.webp" width={1000} height={1060} alt="" sizes={SIZES} data-hidden={!open || undefined} />
      </div>
      <div className={css.learn} aria-live="polite">
        <p className={css.says}>“{who.says}”</p>
        <dl>
          <div><dt>Who paid</dt><dd>{PAYER}</dd></div>
          <div><dt>Which shop</dt><dd data-locked={who.shop === null || undefined}>{who.shop ?? secret(40)}</dd></div>
          <div><dt>What for</dt><dd data-locked={who.word === null || undefined}>{who.word ?? secret(71)}</dd></div>
          <div><dt>Can spend it</dt><dd>{who.spends ? "Yes" : "No"}</dd></div>
        </dl>
      </div>
    </div>
  );
}

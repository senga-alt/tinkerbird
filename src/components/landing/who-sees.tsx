"use client";

import { useState } from "react";
import { Layer } from "@/components/counter/layer";
import css from "./landing.module.css";

const PAYER = "0xA036…8b95";
type Viewer = { id: string; name: string; says: string; because: string; /** Null where they learn nothing. */ facts: [paid: string | null, amount: string | null, shop: string | null, word: string | null]; spends: boolean };
/** What each of them learns from this one payment. Checked against the payment itself, not promised. */
const VIEWERS: Viewer[] = [
  { id: "public", name: "Everyone else", says: "Someone paid someone 0.05 USDT.", because: "That’s all BNB Chain shows. Which shop, and what for, is locked inside.", facts: [PAYER, "0.05 USDT", null, null], spends: false },
  { id: "counter", name: "The counter’s phone", says: "Ukulele is paid.", because: "It holds one key, for listening to its own counter. Lose the phone and the money stays put.", facts: [PAYER, "0.05 USDT", "Front counter", "Ukulele"], spends: false },
  { id: "customer", name: "Your customer", says: "I paid Front counter.", because: "They know their own payment. They can’t see what else you took today.", facts: ["Themselves", "0.05 USDT", "Front counter", "Ukulele"], spends: false },
  { id: "anomapay", name: "AnomaPay", says: "I made the proof for it.", because: "Its server sees each payment it proves, and the address it went to. It can’t spend it.", facts: [PAYER, "0.05 USDT", "The counter’s address", "Could work it out"], spends: false },
  { id: "owner", name: "You, the owner", says: "It’s mine to spend.", because: "Only your own phone holds the key that moves the money.", facts: [PAYER, "0.05 USDT", "Front counter", "Ukulele"], spends: true },
];
const FACTS = ["Who paid", "How much", "Which shop", "Sale word"];

/** The locked part of the real payment, and who can see through it. */
export function WhoSees({ locked }: { locked: string }) {
  const [id, setId] = useState("public");
  const who = VIEWERS.find((one) => one.id === id)!, open = who.facts[2] !== null;
  return (
    <section className={css.who} aria-labelledby="who">
      <h2 id="who">Who sees what?</h2>
      <fieldset className={css.viewers}>
        <legend>The same payment, seen by</legend>
        {VIEWERS.map((one) => <label key={one.id}><input type="radio" name="viewer" value={one.id} checked={one.id === id} onChange={() => setId(one.id)} /><span>{one.name}</span></label>)}
      </fieldset>
      <div className={css.lock} data-open={open || undefined} aria-hidden="true">
        <p>{locked}</p>
        <div><Layer word="ukulele" layer="landed" className={css.lockShade} /><Layer word="ukulele" layer="object" /></div>
      </div>
      <div className={css.learn} aria-live="polite">
        <p className={css.says}>“{who.says}”</p>
        <p className={css.because}>{who.because}</p>
        <dl>
          {FACTS.map((name, i) => <div key={name}><dt>{name}</dt><dd data-locked={who.facts[i] === null || undefined}>{who.facts[i] ?? <><span className={css.sr}>Locked</span><span aria-hidden="true">{locked.slice(40 + i * 31, 58 + i * 31)}</span></>}</dd></div>)}
          <div><dt>Can spend it</dt><dd>{who.spends ? "Yes" : "No"}</dd></div>
        </dl>
      </div>
    </section>
  );
}

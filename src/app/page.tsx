import type { Metadata } from "next";
import Image from "next/image";
import { Closing } from "@/components/landing/closing";
import { CounterDemo } from "@/components/landing/counter-demo";
import { Mark } from "@/components/mark";
import css from "@/components/landing/landing.module.css";
import { WhoSees } from "@/components/landing/who-sees";
import { lockedText } from "@/lib/demo/locked";

const PAID = "https://bscscan.com/tx/0xdb3ab61b625c6faa46ce5eeda1364411ba56f3b0df587a1e0f1b8ea8c952e5b2";
const CASHED = "https://bscscan.com/tx/0x0cd07c8cf1c055e4022695df401c225522f70df040047f1cf4de6ac53c348b26";

/** One real sale, and the fake it's told apart from. The screens are recordings, standing in a shop we drew. */
const STORY = [
  { shot: "silence", says: "Silence", title: "A fake payment", alt: "A customer’s phone says paid, stamped fake. The counter beside it still shows its code: nothing has landed yet" },
  { shot: "voice", says: "21.4 s", title: "A real one speaks", alt: "The counter on a shop table, turned green: 0.10 USDT, croissant, paid and final" },
  { shot: "chain", says: "Hidden", title: "Which shop was paid", alt: "What BNB Chain shows: who paid, 0x0B24…C28b. How much, 0.10 USDT. Paid to AnomaPay. Which shop, not shown" },
  { shot: "owner", says: "0.10 USDT", title: "Only you can spend it", alt: "The owner’s phone: 0.10 USDT from the front counter, with a button to cash out" },
];

// From here the home screen gets the owner's app: it is the one people keep.
export const metadata: Metadata = { appleWebApp: { capable: true, title: "Tinkerbird", statusBarStyle: "black-translucent" } };

export default function Home() {
  return (
    <main className={css.page}>
      <CounterDemo>
        <section className={css.plain} aria-labelledby="who">
          <div className={css.intro}>
            <h2 id="who">Who sees what?</h2>
            <p>AnomaPay locks each payment, and keeps hearing apart from spending. That’s why a counter can hold a key that only listens.</p>
          </div>
          <WhoSees locked={lockedText(100)} />
          <div className={css.limits}>
            <h3>What it doesn’t hide</h3>
            <ul>
              <li>Who paid, and how much, from an ordinary wallet.</li>
              <li>The payment from AnomaPay’s own server.</li>
              <li>A link to you, if you cash out right after a sale.</li>
              <li>A small crowd. The fewer shops use AnomaPay, the easier it is to guess.</li>
            </ul>
            <p>It isn’t instant. Half of 22 test payments were heard within 19.8 seconds, and the slowest took 37.4. In the first sale between two phones, scanning, choosing the wallet and approving took 69 seconds before that.</p>
          </div>
        </section>
      </CounterDemo>
      <section className={css.story} aria-labelledby="story">
        <h2 id="story">Ten cents, all the way.</h2>
        <ol>
          {STORY.map(({ shot, says, title, alt }) => (
            <li key={shot}>
              <Image src={`/story/${shot}.webp`} width={620} height={818} alt={alt} sizes="(min-width: 900px) 22vw, 46vw" />
              <p className={css.figure}>{says}</p>
              <h3>{title}</h3>
            </li>
          ))}
        </ol>
        <p className={css.note}>One real sale between two phones, 26 December 2026, timed from the customer’s signature. The screens are recordings, the shop around them is drawn, and we made the fake. AnomaPay kept 0.013628 USDT when we cashed out.</p>
        <p className={css.proof}><a href={PAID} target="_blank" rel="noreferrer">See the payment</a> <a href={CASHED} target="_blank" rel="noreferrer">See the cash-out</a></p>
      </section>
      <Closing />
      <footer className={css.foot}><Mark /><p>Tinkerbird. Private USDT payments on BNB Chain, through AnomaPay.</p></footer>
    </main>
  );
}

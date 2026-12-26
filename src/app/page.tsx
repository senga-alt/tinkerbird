import type { Metadata } from "next";
import Image from "next/image";
import { Closing } from "@/components/landing/closing";
import { CounterDemo } from "@/components/landing/counter-demo";
import { Mark } from "@/components/mark";
import css from "@/components/landing/landing.module.css";
import { WhoSees } from "@/components/landing/who-sees";
import { lockedText } from "@/lib/demo/locked";

const PAID = "https://bscscan.com/tx/0x787b0180e2feb394c173fbfc6ac4e3bbed76a86f1fff559becda9625c21b76ff";
const CASHED = "https://bscscan.com/tx/0x7cd416a34fdaa7c31b0588610a79f748efb6ea1e2f972c508e145f01696069ab";

/** Close-ups of real screens. What changes from one to the next is the figure and what lies under it. */
const STORY = [
  { shot: "sent", time: "0 s", title: "Your customer pays", alt: "The customer’s phone: 0.05 USDT, sent" },
  { shot: "heard", time: "20.0 s", title: "The counter says it", alt: "The counter: 0.05 USDT and a ukulele, on green" },
  { shot: "tray", time: "26.6 s", title: "It’s on your phone", alt: "The owner’s phone: 0.05 USDT, with the ukulele lying on it" },
  { shot: "cashed", time: "+15.5 s", title: "You cash out", alt: "The owner’s phone: 0.03625 USDT, cashed out" },
];

// From here the home screen gets the owner's app: it is the one people keep.
export const metadata: Metadata = { appleWebApp: { capable: true, title: "Tinkerbird", statusBarStyle: "black-translucent" } };

export default function Home() {
  return (
    <main className={css.page}>
      <CounterDemo />
      <section className={css.story} aria-labelledby="story">
        <h2 id="story">Five cents, all the way.</h2>
        <ol>
          {STORY.map(({ shot, time, title, alt }) => (
            <li key={shot}>
              <Image src={`/story/${shot}.webp`} width={620} height={1343} alt={alt} sizes="(min-width: 900px) 22vw, 46vw" />
              <p className={css.time}>{time}</p>
              <h3>{title}</h3>
            </li>
          ))}
        </ol>
        <p className={css.note}>One real payment on 25 December 2026, in Chrome with a scripted wallet. One demo wallet played both customer and owner. AnomaPay kept 0.01375 as its fee.</p>
        <p className={css.proof}><a href={PAID} target="_blank" rel="noreferrer">See the payment</a> <a href={CASHED} target="_blank" rel="noreferrer">See the cash-out</a></p>
      </section>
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
          </ul>
          <p>It isn’t instant. Half of 22 test payments were heard within 19.8 seconds, and the slowest took 37.4.</p>
        </div>
      </section>
      <Closing />
      <footer className={css.foot}><Mark /><p>Tinkerbird. Private USDT payments on BNB Chain, through AnomaPay.</p></footer>
    </main>
  );
}

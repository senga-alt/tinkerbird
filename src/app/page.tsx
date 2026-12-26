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

const STORY = [
  { shot: "sent", time: "0 s", title: "The customer pays", text: "Scan the counter’s code, check the shop, the price and the word, then pay from a wallet.", alt: "The customer’s phone: 0.05 USDT, “Sent. Now listen.”" },
  { shot: "heard", time: "20.0 s", title: "The counter hears it", text: "It says “Five cents. Ukulele.” and turns green. It is green for nothing else.", alt: "The counter: 0.05 USDT and a ukulele on green, “Paid and final.”" },
  { shot: "tray", time: "26.6 s", title: "It’s on your tray", text: "Your own phone shows what every counter took, wherever you are.", alt: "The owner’s phone: 0.05 USDT, with the ukulele lying on the tray" },
  { shot: "cashed", time: "+15.5 s", title: "You cash out", text: "0.03625 USDT reached an ordinary wallet, after AnomaPay’s fee of 0.01375.", alt: "The owner’s phone: 0.03625 USDT, “Cashed out.”" },
];

// From here the home screen gets the owner's app: it is the one people keep.
export const metadata: Metadata = { appleWebApp: { capable: true, title: "Tinkerbird", statusBarStyle: "black-translucent" } };

export default function Home() {
  return (
    <main className={css.page}>
      <CounterDemo />
      <WhoSees locked={lockedText(1500)} />
      <section className={css.story} aria-labelledby="story">
        <h2 id="story">The same five cents, all the way.</h2>
        <ol tabIndex={0} aria-label="Four screens from one payment">
          {STORY.map(({ shot, time, title, text, alt }) => (
            <li key={shot}>
              <p className={css.time}>{time}</p>
              <Image src={`/story/${shot}.webp`} width={620} height={1343} alt={alt} sizes="(min-width: 900px) 22vw, 68vw" />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
        <p className={css.note}>Real screens from one payment on 25 December 2026, made in Chrome with a scripted wallet. One demo wallet played both the customer and the owner. Times count from pressing Pay, and the last one from pressing Cash out.</p>
        <p className={css.proof}><a href={PAID} target="_blank" rel="noreferrer">See the payment</a> <a href={CASHED} target="_blank" rel="noreferrer">See the cash-out</a></p>
      </section>
      <section className={css.plain} aria-labelledby="why">
        <div>
          <h2 id="why">Why it needs AnomaPay</h2>
          <p>An ordinary wallet has one address that anyone can watch. Give staff a way to check it, and the whole street can check it too.</p>
          <p>AnomaPay locks each payment and keeps hearing apart from spending. So a counter can have a key that only hears, and the public can’t tell which shop was paid.</p>
        </div>
        <div>
          <h2>What it doesn’t hide</h2>
          <ul>
            <li>Paying from an ordinary wallet shows who paid and how much. Only the shop is hidden.</li>
            <li>AnomaPay’s server sees the payments it makes proofs for.</li>
            <li>Cashing out shows the wallet it goes to and the amount. Right after a sale, someone could connect the two.</li>
            <li>It isn’t instant. Of 22 test payments on a computer, half were heard within 19.8 seconds, 20 within 27.1, and the slowest took 37.4.</li>
            <li>A voice can be faked by another phone. The counter’s own screen decides.</li>
          </ul>
        </div>
      </section>
      <Closing />
      <footer className={css.foot}><Mark /><p>Tinkerbird. Private USDT payments on BNB Chain, through AnomaPay.</p></footer>
    </main>
  );
}

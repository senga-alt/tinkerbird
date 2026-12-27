"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import base from "@/components/counter/counter.module.css";
import { Mark } from "@/components/mark";
import { Studs } from "@/components/studs/studs";
import type { Payment, Step } from "@/lib/demo/payment";
import { watchOffer } from "@/lib/home-screen";
import { money } from "@/lib/money";
import { picture, type Layer } from "@/lib/pictures";
import { FALL_MS, type Mood } from "@/lib/studs/field";
import { VoicePlayer } from "@/lib/voice/player";
import { awake, Early } from "./early";
import css from "./landing.module.css";
import { useReady } from "./ready";
import { Shop } from "./shop";
import type { Moment } from "./shop-screen";
import shop from "./shop.module.css";

const kit = () => import("@/lib/demo/payment");
const nap = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Long enough to read each step. The work itself is often quicker. */
const STEP_MS = 750;
/** After this long without an answer, the page says it is still trying. */
const SLOW_MS = 4500;
/** Green means "just paid", here as on the counter (lib/counter/view.ts). After this it is an earlier payment. */
const FRESH_MS = 30_000;
const ems = (text: string) => [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.49 : 0.25), 0);
const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

type Scene = { state: string; ground: "listening"; mood: Mood; amount: string | null };

/** One screenful of the counter's own surface, with the landing page's words on it. */
function Surface({ scene, label, children, id, className = "", afterMs = 0 }: { scene: Scene; label: string; children: ReactNode; id?: string; className?: string; afterMs?: number }) {
  const at = useRef<HTMLElement>(null), ready = useReady(at, afterMs);
  const { state, ground, mood, amount } = scene;
  return (
    <section ref={at} id={id} aria-label={label} className={`${base.shell} ${css.surface} ${className}`} data-ground={ground} data-state={state} data-stage="object">
      {ready && <Studs scene={state} ground={ground} mood={mood} figure={amount} sign={null} part={0} landing={null} />}
      <div className={base.screen}>
        <div className={base.region} data-stud="region" aria-hidden="true" />
        {children}
      </div>
    </section>
  );
}

function Amount({ text }: { text: string }) {
  return <p className={base.amount} data-long={text.length > 5 || undefined} style={{ "--ems": ems(text) } as CSSProperties}><span data-stud="figure">{text}</span><small data-stud="clear">USDT</small></p>;
}

/** Why a counter has to be hard to fool. Read again on 26 December 2026. */
const REPORT = "https://www.gncrypto.news/news/counterfeit-usdt-tokens-defraud-venezuelan-merchants";

/** The pictures that land on the counter. They are fetched before they are needed, or the ukulele would arrive late. */
const PARTS: Layer[] = ["near", "landed", "object"];
const drawn = () => Promise.allSettled(PARTS.map((part) => { const image = new Image(); image.src = picture("ukulele", part); return image.decode(); }));

type Phase = { at: "idle" | "failed" } | { at: Step; slow?: boolean } | { at: "heard" | "earlier"; paid: Payment; says: string; tag: string; when: number };
const STEPS: Record<Step, [string, string]> = {
  reading: ["Reading it from BNB Chain.", "One payment, made with real USDT."],
  opening: ["Opening it.", "With a key that can listen and can’t spend."],
  asking: ["Is it final?", "Two separate node operators have to agree."],
};
/** What the counter in the picture shows meanwhile. */
const MOMENTS: Record<Phase["at"], Moment> = { idle: "waiting", reading: "waiting", opening: "checking", asking: "checking", heard: "heard", earlier: "earlier", failed: "deaf" };

/** The first screen, then whatever the page puts after it, then the counter to cheat. Both ends share one real payment. */
export function CounterDemo({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const go = useRef<HTMLButtonElement>(null), voice = useRef<VoicePlayer | null>(null), turn = useRef(0), known = useRef<Promise<Payment> | null>(null);
  const level = useCallback(() => voice.current?.level() ?? 0, []);
  const real = useCallback(() => (known.current ??= kit().then(({ hearIt }) => hearIt()).catch((error) => { known.current = null; throw error; })), []);

  const hear = async () => {
    const mine = ++turn.current, still = () => mine === turn.current;
    // Inside the tap, or a phone stays mute.
    const player = (voice.current ??= new VoicePlayer());
    void player.unlock();
    setPhase({ at: "reading" });
    const slow = setTimeout(() => still() && setPhase((was) => (was.at in STEPS ? { ...(was as { at: Step }), slow: true } : was)), SLOW_MS);
    try {
      let shown = Promise.resolve<unknown>(nap(STEP_MS));
      const work = kit().then(({ hearIt }) => hearIt((step) => { if (step !== "reading") shown = shown.then(() => { if (still()) setPhase((was) => ({ at: step, slow: "slow" in was && was.slow })); return nap(STEP_MS); }); }));
      known.current = work;
      const [paid, { phrase }] = await Promise.all([work, import("@/lib/voice/say"), drawn()]);
      await shown;
      if (!still()) return;
      const { clips, text } = phrase(paid.amount, 18, paid.word), heard = { paid, says: text, tag: `${paid.log.transactionHash}${mine}`, when: Date.now() };
      setPhase({ at: "heard", ...heard });
      void player.say(["call", ...clips], text, performance.now() + FALL_MS - 50);
      setTimeout(() => still() && setPhase({ at: "earlier", ...heard }), FRESH_MS);
    } catch {
      known.current = null;
      if (still()) setPhase({ at: "failed" });
    } finally { clearTimeout(slow); }
  };

  // Somebody on a slow connection may have pressed before this could hear it.
  useEffect(() => { if (awake()) go.current?.click(); }, []);
  // From here the home screen gets the owner's page. An offer made now is kept for that page.
  useEffect(() => watchOffer("/owner").stop, []);
  // The kit is large. It is fetched once the page is quiet, so the first tap doesn't wait for it.
  useEffect(() => {
    const player = (voice.current ??= new VoicePlayer());
    const load = () => { kit().catch(() => {}); void drawn(); void player.ready(["call", "5-cents", "ukulele"]); };
    player.warm();
    const timer = setTimeout(load, 2500);
    return () => { clearTimeout(timer); turn.current = -1; };
  }, []);

  const landed = "paid" in phase ? phase : null, step = phase.at in STEPS ? STEPS[phase.at as Step] : null;
  const paid = useMemo(() => landed && { word: landed.paid.word, amount: landed.paid.amount, tag: landed.tag, at: landed.when }, [landed]);

  return (
    <>
      <Early />
      <section aria-label="Tinkerbird" className={shop.hero}>
        <div className={shop.room}>
          <header className={shop.head}><p><Mark />Tinkerbird</p><Link href="/owner">Open your shop</Link></header>
          <Shop moment={MOMENTS[phase.at]} paid={paid} hushed={step !== null} level={level} />
          <div className={shop.words}>
            <div className={shop.text} data-landed={phase.at === "heard" || undefined} aria-live="polite">
              <h1 className={shop.claim}>{landed ? `“${landed.says}”` : step ? step[0] : phase.at === "failed" ? "I can’t hear right now." : "Money should be heard, not seen."}</h1>
              <p className={shop.say}>
                {landed ? `${phase.at === "heard" ? "Paid and final." : "Paid earlier, so it isn’t green now."} Everyone can see that somebody paid ${money(landed.paid.amount)} USDT. The chain doesn’t say which shop.`
                  : step ? ("slow" in phase && phase.slow ? "The connection is slow. Still trying." : step[1])
                  : phase.at === "failed" ? "I couldn’t reach BNB Chain, and I won’t guess."
                  : "With an ordinary address, every customer can see what your shop takes. With Tinkerbird, the chain doesn’t show which shop was paid."}
              </p>
              {phase.at === "idle" && <p className={shop.more}>A spare phone says when your USDT has really landed. Built on AnomaPay.</p>}
              {landed && <p className={shop.more}>A real payment from {day(landed.paid.at)}. Your browser just fetched it, opened it, and had two node operators vouch for it. <a href={`https://bscscan.com/tx/${landed.paid.log.transactionHash}`} target="_blank" rel="noreferrer">See the transaction</a></p>}
            </div>
            <div className={shop.buttons}>
              {landed ? <><button type="button" onClick={() => void hear()}>Again</button><a className={shop.go} href="#who">Who sees what?</a></>
                : <>{phase.at === "idle" && <Link href="/try">Try a sale</Link>}<button ref={go} type="button" className={shop.go} data-hear="" suppressHydrationWarning disabled={step !== null} onClick={() => void hear()}>{step ? "Listening…" : phase.at === "failed" ? "Try again" : "Hear it"}</button></>}
            </div>
          </div>
        </div>
      </section>
      {children}
      <Fool real={real} />
    </>
  );
}

type Trick = "receipt" | "forged" | "again";
const TRICKS: { id: Trick; label: string }[] = [
  { id: "receipt", label: "Show a fake receipt" },
  { id: "forged", label: "Forge the payment" },
  { id: "again", label: "Reuse an old payment" },
];
const DUE = 500n * 10n ** 18n;

/** A counter with a sale open, and three ways to cheat it. The last two go through the counter's real checks. */
function Fool({ real }: { real: () => Promise<Payment> }) {
  const [tried, setTried] = useState<Trick[]>([]);
  const [now, setNow] = useState<{ trick: Trick; why: string | null; failed?: boolean } | null>(null);
  const [scene] = useState<Scene>({ state: "waiting", ground: "listening", mood: "listening", amount: "500.00" });
  const turn = useRef(0);

  const attempt = async (trick: Trick) => {
    const mine = ++turn.current;
    setNow({ trick, why: null });
    let why = "The counter can’t see a customer’s screen. It only listens to BNB Chain.", failed = false;
    try {
      if (trick === "receipt") await nap(1100);
      else {
        const [{ forge, repeat }, paid] = await Promise.all([kit(), real()]);
        if (trick === "forged") why = `${(await Promise.all([forge(paid), nap(1100)]))[0].why} No node operator vouches for it.`;
        else why = `${(await Promise.all([repeat(paid, DUE), nap(1100)]))[0].why} Each sale has its own secret.`;
      }
    } catch { why = "I couldn’t reach BNB Chain, so this trick wasn’t checked. Try it again."; failed = true; }
    if (mine !== turn.current) return;
    setNow({ trick, why, failed });
    if (!failed) setTried((was) => (was.includes(trick) ? was : [...was, trick]));
  };

  const all = tried.length === TRICKS.length, done = now?.why;
  return (
    <Surface scene={scene} label="Try to fool it" id="fool" className={css.fool} afterMs={1200}>
      <header className={css.head} data-stud="clear"><p className={css.logo}><Mark />Front counter</p><p className={css.status}>Lemon, not paid</p></header>
      <Amount text="500.00" />
      <div className={`${base.stage} ${css.hand}`} data-stud="hub">{now && <Slip key={now.trick} trick={now.trick} refused={now.why !== null && !now.failed} />}</div>
      <div className={base.words} data-stud="clear" aria-live="polite">
        <h2 className={`${base.headline} ${css.claim}`}>{!now ? "Try to fool it." : !done ? "Listening…" : now.failed ? "I couldn’t check." : all ? "Not a sound." : "Nothing landed."}</h2>
        <p className={base.message}>{done ?? (now ? "Has anything really arrived?" : <>Shops in Venezuela have <a href={REPORT} target="_blank" rel="noreferrer">handed over goods for fake USDT</a>. Now a customer says they’ve paid you 500.</>)}</p>
      </div>
      <div className={css.tricks} data-stud="clear">
        {TRICKS.map(({ id, label }) => (
          <button key={id} type="button" onClick={() => void attempt(id)} disabled={now !== null && !done} data-tried={tried.includes(id) || undefined}>
            <span>{label}</span><small>{tried.includes(id) ? "Refused" : "Try it"}</small>
          </button>
        ))}
        <p>The last two run the counter’s real checks.</p>
      </div>
    </Surface>
  );
}

/** What the cheat holds up. It is deliberately not made of the counter's own stuff. */
function Slip({ trick, refused }: { trick: Trick; refused: boolean }) {
  return (
    <div className={css.slip} data-trick={trick} data-refused={refused || undefined} aria-hidden="true">
      {trick === "receipt" ? <><i>✓</i><b>Transfer successful</b><strong>500.00 USDT</strong><small>To Front counter</small><small>Completed just now</small></>
        : trick === "forged" ? <><b>Payment event</b><strong>Copied</strong><small>From contract</small><code>0x1111…1111</code></>
        : <><b>Payment event</b><strong>0.05 USDT</strong><small>Transaction, sent again</small><code>0x787b…76ff</code></>}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import base from "@/components/counter/counter.module.css";
import { Layer } from "@/components/counter/layer";
import { Mark } from "@/components/mark";
import { Studs } from "@/components/studs/studs";
import type { Payment, Step } from "@/lib/demo/payment";
import { watchOffer } from "@/lib/home-screen";
import { money } from "@/lib/money";
import { picture, type Layer as Part } from "@/lib/pictures";
import { FALL_MS, type Mood } from "@/lib/studs/field";
import { VoicePlayer } from "@/lib/voice/player";
import css from "./landing.module.css";
import { useReady } from "./ready";

const kit = () => import("@/lib/demo/payment");
const nap = (ms: number) => new Promise((done) => setTimeout(done, ms));
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** Long enough to read each step. The work itself is often quicker. */
const STEP_MS = 750;
/** After this long without an answer, the page says it is still trying. */
const SLOW_MS = 4500;
/** Green means "just paid", here as on the counter. After this it is an earlier payment. */
const FRESH_MS = 30_000;
const ems = (text: string) => [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.49 : 0.25), 0);
const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

type Scene = { state: string; ground: "listening" | "checking" | "paid" | "deaf"; mood: Mood; amount: string | null; landing?: string | null; level?: () => number };

/** One screenful of the counter's own surface, with the landing page's words on it. */
function Surface({ scene, label, children, id, className = "", afterMs = 0 }: { scene: Scene; label: string; children: ReactNode; id?: string; className?: string; afterMs?: number }) {
  const at = useRef<HTMLElement>(null), ready = useReady(at, afterMs);
  const { state, ground, mood, amount, landing = null, level } = scene;
  return (
    <section ref={at} id={id} aria-label={label} className={`${base.shell} ${css.surface} ${className}`} data-ground={ground} data-state={state} data-stage="object">
      {ready && <Studs scene={state} ground={ground} mood={mood} figure={amount} sign={null} part={0} landing={landing} level={level} />}
      <div className={base.screen}>
        <div className={base.region} data-stud="region" aria-hidden="true" />
        {children}
      </div>
    </section>
  );
}

/** `said`: the words below read it out, together with what it was for. */
function Amount({ text, said = false }: { text: string; said?: boolean }) {
  return <p className={base.amount} aria-hidden={said || undefined} data-long={text.length > 5 || undefined} style={{ "--ems": ems(text) } as CSSProperties}><span data-stud="figure">{text}</span><small data-stud="clear">USDT</small></p>;
}

/** Why a counter has to be hard to fool. Read again on 26 December 2026. */
const REPORT = "https://www.gncrypto.news/news/counterfeit-usdt-tokens-defraud-venezuelan-merchants";

/** What the page shows by itself before anybody presses: the same payment, landing once, without a sound. */
const REPLAY = { word: "ukulele", parts: ["near", "landed", "object"] as Part[], afterMs: 1300 };

type Phase = { at: "idle" | "replay" | "rested" } | { at: Step; slow?: boolean } | { at: "heard" | "earlier"; paid: Payment; turn: number } | { at: "failed" };
const STEPS: Record<Step, [string, string]> = {
  reading: ["Reading it from BNB Chain.", "One payment, made with real USDT."],
  opening: ["Opening it.", "With a key that can listen and can’t spend."],
  asking: ["Is it final?", "Two separate node operators have to agree."],
};

export function CounterDemo() {
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [level, setLevel] = useState<() => number>(() => () => 0);
  const voice = useRef<VoicePlayer | null>(null), turn = useRef(0), known = useRef<Promise<Payment> | null>(null);
  const real = useCallback(() => (known.current ??= kit().then(({ hearIt }) => hearIt()).catch((error) => { known.current = null; throw error; })), []);

  const hear = async () => {
    const mine = ++turn.current, still = () => mine === turn.current;
    // Inside the tap, or a phone stays mute.
    const player = (voice.current ??= new VoicePlayer());
    void player.unlock();
    setLevel(() => () => player.level());
    setPhase({ at: "reading" });
    const slow = setTimeout(() => still() && setPhase((was) => (was.at in STEPS ? { ...(was as { at: Step }), slow: true } : was)), SLOW_MS);
    try {
      let shown = Promise.resolve<unknown>(nap(STEP_MS));
      const work = kit().then(({ hearIt }) => hearIt((step) => { if (step !== "reading") shown = shown.then(() => { if (still()) setPhase({ at: step }); return nap(STEP_MS); }); }));
      known.current = work;
      const paid = await work, { phrase } = await import("@/lib/voice/say");
      await shown;
      if (!still()) return;
      const { clips, text } = phrase(paid.amount, 18, paid.word);
      setPhase({ at: "heard", paid, turn: mine });
      void player.say(["call", ...clips], text, performance.now() + FALL_MS - 50);
      setTimeout(() => still() && setPhase({ at: "earlier", paid, turn: mine }), FRESH_MS);
    } catch {
      known.current = null;
      if (still()) setPhase({ at: "failed" });
    } finally { clearTimeout(slow); }
  };

  // The best thing it does is on the first screen: a payment lands and everything turns green. It waits for its pictures.
  useEffect(() => {
    let over = false;
    const drawn = REPLAY.parts.map((part) => { const image = new Image(); image.src = picture(REPLAY.word, part); return image.decode(); });
    void Promise.all([nap(REPLAY.afterMs), ...drawn]).then(async () => {
      if (over) return;
      setPhase((was) => (was.at === "idle" ? { at: "replay" } : was));
      await nap(FRESH_MS);
      if (!over) setPhase((was) => (was.at === "replay" ? { at: "rested" } : was));
    }, () => {});
    return () => { over = true; };
  }, []);
  // From here the home screen gets the owner's page. An offer made now is kept for that page.
  useEffect(() => watchOffer("/owner").stop, []);
  // The kit is large. It is fetched once the page is quiet, so the first tap doesn't wait for it.
  useEffect(() => {
    const load = () => { void kit(); for (const clip of ["call", "en/5-cents", "en/ukulele"]) void fetch(`/voice/${clip}.m4a`).catch(() => {}); };
    (voice.current ??= new VoicePlayer()).warm();
    const timer = setTimeout(load, 2500);
    return () => { clearTimeout(timer); turn.current = -1; };
  }, []);

  const paid = "paid" in phase ? phase.paid : null, step = phase.at in STEPS ? STEPS[phase.at as Step] : null;
  const replay = phase.at === "replay" || phase.at === "rested", opening = replay || phase.at === "idle", word = paid?.word ?? (replay ? REPLAY.word : null);
  const scene: Scene = {
    state: phase.at === "failed" ? "deaf" : phase.at === "earlier" ? "earlier" : phase.at === "heard" ? "heard" : step ? "checking" : replay ? phase.at : "start",
    ground: phase.at === "failed" ? "deaf" : phase.at === "heard" || phase.at === "replay" ? "paid" : step ? "checking" : "listening",
    mood: phase.at === "failed" ? "still" : step ? "checking" : paid || phase.at === "replay" ? "still" : "listening",
    amount: paid && money(paid.amount), landing: phase.at === "heard" ? `${paid!.log.transactionHash}${phase.turn}` : phase.at === "replay" ? "replay" : null, level,
  };

  return (
    <>
      <Surface scene={scene} label="Tinkerbird" className={css.hero}>
        <header className={css.head} data-stud="clear"><p className={css.logo}><Mark />Tinkerbird</p>{paid ? <p className={css.status}>{phase.at === "heard" ? "Heard just now" : "Heard earlier"}</p> : <Link href="/owner">Open your shop</Link>}</header>
        {scene.amount && <Amount text={scene.amount} said />}
        <div className={base.stage} data-stud="hub">
          {phase.at === "asking" && <Layer word="ukulele" layer="near" className={`${base.layer} ${base.above}`} />}
          {word && (
            <div key={paid ? (phase as { turn: number }).turn : "replay"}>
              <Layer word={word} layer="near" className={`${base.layer} ${base.closing}`} />
              <Layer word={word} layer="landed" className={`${base.layer} ${base.landed}`} />
              <Layer word={word} layer="object" className={`${base.layer} ${base.object}`} />
            </div>
          )}
        </div>
        <div className={base.words} data-stud="clear" aria-live="polite">
          {!paid && <h1 className={`${base.headline} ${css.claim}`} data-small={!opening || undefined}>{phase.at === "failed" ? "I can’t hear right now." : step ? step[0] : "Hear when your USDT has really landed."}</h1>}
          {paid && <p className={css.sr}>{scene.amount} USDT.</p>}
          {paid && <h1 className={base.word}>{capital(paid.word)}</h1>}
          <p className={base.message}>{phase.at === "failed" ? "I couldn’t reach BNB Chain, and I won’t guess." : step ? ("slow" in phase && phase.slow ? "The connection is slow. Still trying." : step[1]) : paid ? (phase.at === "heard" ? "Paid and final." : "Paid earlier. Not a new payment.") : "A spare phone on the counter says it out loud. It can’t spend your money, and the chain can’t show whose shop was paid."}</p>
          {opening && <p className={base.detail} aria-live="off">{replay ? "Built on AnomaPay. This ukulele is a real payment from 25 December, replayed." : "Built on AnomaPay, for shops that take USDT. Try it here without a wallet."}</p>}
          {paid && <p className={base.detail}>A real payment from {day(paid.at)}. Your browser just fetched it, opened it, and had two node operators vouch for it: {paid.by.slice(0, 2).join(" and ")}. <a href={`https://bscscan.com/tx/${paid.log.transactionHash}`} target="_blank" rel="noreferrer">See the transaction</a></p>}
        </div>
        <div className={`${base.buttons} ${css.buttons}`} data-stud="clear">
          {paid ? <><button type="button" className={base.other} onClick={() => void hear()}>Again</button><a className={base.main} href="#fool">Try to fool it</a></>
            : <>{opening && <Link className={base.other} href="/try">Try a sale</Link>}<button type="button" className={base.main} disabled={step !== null} onClick={() => void hear()}>{phase.at === "failed" ? "Try again" : step ? "Listening…" : "Hear it"}</button></>}
        </div>
      </Surface>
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

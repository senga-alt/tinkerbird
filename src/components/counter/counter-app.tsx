"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { keepAwake } from "@/lib/counter/awake";
import { NAP_MS, type Session, type Snapshot } from "@/lib/counter/session";
import { BAD_PAIRING, BAD_PASTE, ELSEWHERE, failed, STARTING, taken, UNPAIRED, UNPAIRED_APP, viewOf, type Action, type State, type View } from "@/lib/counter/view";
import { cantStayOn, isApp, isApple, keepOffline, watchOffer, type Offer } from "@/lib/home-screen";
import { press, typed } from "@/lib/money";
import { CounterScreen } from "./counter-screen";

/** The screen is worked out again at least this often, so "2 minutes ago" stays true. */
const LOOK_AGAIN_MS = 15_000;
/** Another tab gets this long to let go before this one says so. */
const HANDOVER_MS = 600;

export type Now = { snapshot: Snapshot; at: number };

/** Runs one counter in this tab, and only one. Returns what the screen needs. */
function useCounter() {
  const [before, setBefore] = useState<View>(STARTING);
  const [live, setLive] = useState<Now | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [level, setLevel] = useState<() => number>(() => () => 0);
  /** Answers "keep this counter or replace it?" while that is on screen. */
  const [link, setLink] = useState<string | null>(null);
  const [choose, setChoose] = useState<((replace: boolean) => void) | null>(null);

  /** Whether the phone keeps its screen on, and whether staff have seen to it themselves. */
  const [awake, setAwake] = useState(true);
  const [seenTo, setSeenTo] = useState(false);

  useEffect(() => {
    let over = false;
    let close = () => {};
    let release = () => {};
    const quit = new AbortController();
    const until = new Promise<void>((resolve) => (release = resolve));

    const run = async () => {
      if (over) return;
      setBefore(STARTING);
      const { boot, keep, linkOf, pairing } = await import("@/lib/counter/boot");
      const found = await pairing(location.hash);
      if (over) return;
      if (found.kind === "none") return setBefore(isApple() && isApp() ? UNPAIRED_APP : UNPAIRED);
      if (found.kind === "bad") return setBefore(BAD_PAIRING);
      // By now everything this page is made of has been loaded. Only a shop's counter has to open without internet, and
      // saving a hundred pictures for anybody else would hold up the practice sale they came for.
      void keepOffline("/counter").catch(() => false);
      let paired = found.kind === "paired" ? found.pairing : found.kept;
      if (found.kind === "taken") {
        setBefore(taken(found.kept.name, found.fresh.name));
        const replace = await new Promise<boolean>((resolve) => setChoose(() => resolve));
        if (over) return;
        setChoose(null);
        setBefore(STARTING);
        if (replace) keep((paired = found.fresh));
      }
      setLink(linkOf(paired));
      const counter = await boot(paired);
      if (over) return counter.close();
      close = counter.close;
      const { session, level } = counter;
      session.subscribe(() => setLive({ snapshot: session.getSnapshot(), at: Date.now() }));
      setSession(session);
      setLevel(() => level);
      await session.start();
      await until;
    };
    const start = () => run().catch(() => over || setBefore(failed("Check the internet, and that this browser isn’t in private mode. Then try again.")));

    // Two tabs would announce every payment twice. The second waits, and takes over if the first closes.
    const wait = setTimeout(() => setBefore(ELSEWHERE), HANDOVER_MS);
    if (navigator.locks) {
      navigator.locks.request("tinkerbird-counter", { signal: quit.signal }, () => { clearTimeout(wait); return start(); }).catch(() => {});
    } else {
      clearTimeout(wait);
      void start();
    }
    // The owner's code can be scanned again while this page is open.
    const again = () => location.hash.length > 1 && location.reload();
    addEventListener("hashchange", again);
    return () => { over = true; clearTimeout(wait); quit.abort(); removeEventListener("hashchange", again); close(); release(); setSession(null); setLive(null); };
  }, []);

  useEffect(() => {
    if (!session) return;
    let hiddenAt = Infinity;
    const letGo = keepAwake((kept) => { setAwake(kept); if (kept) setSeenTo(false); }, { lock: cantStayOn() ? undefined : navigator.wakeLock });
    const seen = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return session.sleep(); }
      session.wake();
      // It did turn off, or was put away. Whatever staff changed didn't help, so they are told again.
      if (Date.now() - hiddenAt > NAP_MS) setSeenTo(false);
    };
    document.addEventListener("visibilitychange", seen);
    addEventListener("offline", session.offline);
    addEventListener("online", session.online);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      removeEventListener("offline", session.offline);
      removeEventListener("online", session.online);
      letGo();
    };
  }, [session]);

  const look = useCallback(() => setLive((was) => was && { ...was, at: Date.now() }), []);
  const stayOn = useCallback(() => setSeenTo(true), []);
  return { before, live, session, look, level, choose, link, setBefore, drowsy: !awake && !seenTo, stayOn };
}

export function CounterApp() {
  return <CounterBoard {...useCounter()} />;
}

/** One running session on screen: what staff type and press goes in, what it knows comes out. */
type Board = Pick<ReturnType<typeof useCounter>, "before" | "live" | "session" | "look" | "level"> & Partial<ReturnType<typeof useCounter>> & {
  /** Set on the practice page: what its code opens instead of a payment, and who wants to know what is on screen. */
  practice?: { code: string; tell: (state: State) => void };
};
export function CounterBoard({ before, live, session, look, level, choose = null, link = null, setBefore, drowsy = false, stayOn, practice }: Board) {
  const [typing, setTyping] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [offer, setOffer] = useState<Offer>(null);
  const [showing, setShowing] = useState(false);
  const [copied, setCopied] = useState(false);
  const starting = useRef(false), home = useRef<ReturnType<typeof watchOffer> | null>(null);

  const router = useRouter(), [opening, open] = useTransition();
  const real = !practice, tell = practice?.tell;
  useEffect(() => {
    if (!real) return;
    const watch = (home.current = watchOffer("/counter", setOffer));
    return watch.stop;
  }, [real]);

  const shown = live ? viewOf(live.snapshot, { typing, asking, offer, showing, copied, drowsy: drowsy ? (isApple() ? "iphone" : "other") : null }, live.at) : before;
  const view = opening ? { ...shown, buttons: shown.buttons.map((button) => ({ ...button, label: "Opening…", off: true })) } : shown;
  const { state, until } = view;
  // The practice page is fetched while this one is being read, so a tap opens it at once.
  const practises = view.buttons.some(({ action }) => action.do === "practice");
  useEffect(() => { if (practises) router.prefetch("/try"); }, [practises, router]);
  const at = live?.at;
  useEffect(() => tell?.(state), [tell, state]);

  useEffect(() => {
    if (at === undefined) return;
    const wait = until === null ? LOOK_AGAIN_MS : Math.min(LOOK_AGAIN_MS, Math.max(50, until - Date.now()));
    const timer = setTimeout(look, wait);
    return () => clearTimeout(timer);
  }, [at, until, look]);

  const act = useCallback(async (action: Action) => {
    if (action.do === "retry" && (!session || session.getSnapshot().broken)) return location.reload();
    if (action.do === "reload") return location.reload();
    if (action.do === "practice") return open(() => router.push("/try"));
    if (action.do === "keep-counter" || action.do === "replace-counter") return choose?.(action.do === "replace-counter");
    if (action.do === "paste-link") {
      const text = await navigator.clipboard.readText().catch(() => null);
      if (text === null) return;
      const code = text.trim().split("/counter#")[1];
      if (!code) return setBefore?.(BAD_PASTE);
      // The page starts again with it, exactly as if the camera had opened the link.
      location.hash = code;
      return;
    }
    if (!session) return;
    setAsking(action.do === "ask-cancel");
    switch (action.do) {
      // The sale on screen goes back to the list, where it keeps waiting.
      case "new-sale": session.showSale(null); return setTyping("");
      case "back": return setTyping(null);
      case "home":
        if (offer === "ask") return void home.current?.ask();
        // An iPhone saves the address as it is now. With the pairing in it, the app opens as this counter.
        if (link) history.replaceState(history.state, "", link);
        return setShowing(true);
      case "home-done": history.replaceState(history.state, "", location.pathname); setCopied(false); return setShowing(false);
      case "copy-link": return void navigator.clipboard.writeText(link ?? "").then(() => setCopied(true), () => {});
      case "start-sale": {
        const due = typed(typing ?? "");
        if (due === null || starting.current) return;
        starting.current = true;
        await session.startSale(due).then(() => setTyping(null)).finally(() => (starting.current = false));
        return;
      }
      case "show": return session.showSale(action.sale);
      case "cancel": return session.cancelSale(action.sale);
      case "clear": return session.clear(action.tag);
      case "accept-late": return session.acceptLate(action.tag);
      case "match": return session.matchByHand(action.tag, action.sale);
      case "clear-missed": return session.clearMissed();
      case "sound-on": return void (await session.turnSoundOn());
      case "screen-only": return session.screenOnly();
      case "retry": return session.retry();
      case "stay-on": return stayOn?.();
    }
  }, [session, typing, choose, offer, link, setBefore, stayOn, router]);

  // Back on a phone goes back to the list, instead of closing the counter.
  // After a reload the browser still remembers an open sale, so nothing moves until the saved sales are read.
  const away = typing !== null || Boolean(live?.snapshot.saleId), recalled = Boolean(live?.snapshot.recalled);
  useEffect(() => {
    if (!session || !recalled) return;
    const inside = Boolean((history.state as { away?: true } | null)?.away);
    if (away && !inside) history.pushState({ ...history.state, away: true }, "");
    else if (!away && inside) history.back();
    const back = () => {
      if ((history.state as { away?: true } | null)?.away || !away) return;
      setTyping(null);
      setAsking(false);
      session.showSale(null);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [away, recalled, session]);

  const key = useCallback((pressed: string) => setTyping((was) => press(was ?? "", pressed)), []);

  // A computer or tablet with a keyboard can type the amount.
  useEffect(() => {
    if (state !== "entry") return;
    const down = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^[\d.]$/.test(event.key)) key(event.key);
      else if (event.key === "Backspace") key("back");
      else if (event.key === "Escape") void act({ do: "back" });
      // On a focused button, Enter already presses that button.
      else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) void act({ do: "start-sale" });
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", down);
    return () => removeEventListener("keydown", down);
  }, [state, key, act]);

  const sale = view.stage === "code" && live ? live.snapshot.sales.find((s) => s.id === view.saleId) : undefined;
  const code = !session || !sale ? null : practice ? practice.code : `${location.origin}/pay#${session.offer(sale)}`;
  return <CounterScreen view={view} counter={live?.snapshot.counter ?? "Counter"} code={code} onAction={(action) => void act(action)} onKey={key} onSound={() => void session?.turnSoundOn()} level={level} />;
}

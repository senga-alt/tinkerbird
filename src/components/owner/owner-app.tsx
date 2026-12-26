"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CashKeep, CashState } from "@/lib/owner/cash";
import type { Shop } from "@/lib/owner/shop";
import type { TillState } from "@/lib/owner/till";
import { keepOffline, watchOffer, type Offer } from "@/lib/home-screen";
import { viewOf, type Action, type Page, type Place } from "@/lib/owner/view";
import type { Found, Wallet } from "@/lib/pay/wallets";
import { OwnerScreen } from "./owner-screen";

const CASHING = "tinkerbird.cashing";
/** This phone's note of a cash-out on its way. If it can't be stored, it is held here as well. */
function notebook(): CashKeep {
  let held: ReturnType<CashKeep["read"]> = null;
  return {
    read() { try { return JSON.parse(localStorage.getItem(CASHING) ?? "null") ?? held; } catch { return held; } },
    write(record) { held = record; try { if (record) localStorage.setItem(CASHING, JSON.stringify(record)); else localStorage.removeItem(CASHING); } catch {} },
  };
}

const HOME: Place = { at: "home" };
const NOTHING: TillState = { takings: [], progress: 0, upTo: null, lost: false, gap: false };
/** The two words the owner is asked for, to show that the paper is right. */
const pickTwo = () => { const first = 1 + (crypto.getRandomValues(new Uint8Array(1))[0] % 6), second = 7 + (crypto.getRandomValues(new Uint8Array(1))[0] % 6); return [first, second] as const; };
const code = (error: unknown) => (error as { code?: number } | undefined)?.code;

/** Reads the chain for this shop while the page is open, and carries its money out when asked. */
async function openTill(shop: Shop, current: () => Shop, change: (shop: Shop) => void) {
  const [{ createTill }, { openLedger }, { seedOf }, { createCash }, out, server, { foundCounters }] = await Promise.all([
    import("@/lib/owner/till"), import("@/lib/owner/ledger"), import("@/lib/owner/words"), import("@/lib/owner/cash"), import("@/lib/owner/cash-out"), import("@/lib/pay/server"), import("@/lib/owner/shop"),
  ]);
  const seed = await seedOf(shop.secret), ledger = await openLedger();
  const all = Array.from({ length: 99 }, (_, i) => i + 1);
  // A shop opened from its words doesn't know which counters it had, so it listens for all it could have had.
  const till = createTill({ seed, ledger, since: shop.restored ? 0 : shop.since, numbers: () => (current().restored ? all : current().counters.map((c) => c.number)) });
  till.subscribe(() => { const now = current(), next = foundCounters(now, till.getState().takings.map((one) => one.counter)); if (next !== now) change(next); });
  const keys = out.keysOf(seed);
  const cash = createCash({
    settings: server.settings, send: server.send as never, progress: server.progress, keep: notebook(), spent: till.spent,
    price: (coins, to, settings) => out.priceCashOut({ coins, to, settings, keys }), build: (coins, to, fee, settings) => out.buildCashOut({ coins, to, fee, settings, keys }),
    isSpent: (mark) => till.getState().takings.some((one) => one.mark === mark && one.spent),
  });
  return { till, cash, pick: out.pickCoins, readAddress: out.readAddress, close: () => { till.stop(); cash.stop(); ledger.close(); } };
}
/** Everything this page can ever load, so that all of it is kept for opening with no internet. */
async function keepWhole() {
  const [{ prepare }] = await Promise.all([import("@/lib/counter/coin"), import("@/lib/shop/keys"), import("@/lib/owner/till"), import("@/lib/owner/ledger"), import("@/lib/owner/words"), import("@/lib/owner/cash"), import("@/lib/owner/cash-out"), import("@/lib/pay/server"), import("@/lib/pay/wallets")]);
  await prepare();
  return keepOffline("/owner");
}
type Tools = Awaited<ReturnType<typeof openTill>>;

export function OwnerApp() {
  const [shop, setShop] = useState<Shop | null | undefined>(undefined);
  const [place, setPlace] = useState<Place>(HOME);
  const [till, setTill] = useState<TillState>(NOTHING);
  const [cash, setCash] = useState<CashState>({ at: "idle" });
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const [words, setWords] = useState<string[] | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [wallets, setWallets] = useState<Found[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [offer, setOffer] = useState<Offer>(null), home = useRef<ReturnType<typeof watchOffer> | null>(null);
  const kept = useRef<Shop | null>(null), tools = useRef<Tools | null>(null), asked = useRef<readonly [number, number]>([1, 7]);

  /** Written down first. A counter that isn't saved must never be handed out: its money could not be found again. */
  const change = useCallback(async (next: Shop) => { const { saveShop } = await import("@/lib/owner/shop"); saveShop(next); kept.current = next; setShop(next); }, []);

  useEffect(() => {
    void import("@/lib/owner/shop").then(({ loadShop }) => { kept.current = loadShop(); setShop(kept.current); }).catch(() => setFailed(true));
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const watch = (home.current = watchOffer("/owner", setOffer));
    // After the shop itself is up. Nobody waits for this.
    const timer = setTimeout(() => void keepWhole().catch(() => false), 3000);
    return () => { watch.stop(); clearTimeout(timer); };
  }, []);

  // The takings belong to the secret: naming a counter or backing up must not start them again.
  const open = Boolean(shop);
  useEffect(() => {
    const mine = kept.current;
    if (!open || !mine) return;
    let over = false, close = () => {};
    void openTill(mine, () => kept.current ?? mine, (next) => void change(next)).then((made) => {
      if (over) return made.close();
      close = made.close;
      tools.current = made;
      made.till.subscribe(() => { setTill(made.till.getState()); setNow(Date.now()); });
      made.cash.subscribe(() => { setCash(made.cash.getState()); setNow(Date.now()); });
      made.cash.resume();
      void made.till.start();
    }).catch(() => over || setFailed(true));
    const look = () => { if (document.visibilityState === "visible") tools.current?.till.look(); };
    document.addEventListener("visibilitychange", look);
    addEventListener("online", look);
    return () => { over = true; close(); tools.current = null; document.removeEventListener("visibilitychange", look); removeEventListener("online", look); };
  }, [open, change]);

  // An on-screen keyboard covers the bottom of the page on iPhones, where the buttons are. The page shrinks to fit above it.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const fit = () => { const covered = innerHeight - seen.height > 120 && seen.scale < 1.05; document.documentElement.style.setProperty("--counter-height", covered ? `${seen.height}px` : ""); if (covered) scrollTo(0, 0); };
    seen.addEventListener("resize", fit);
    return () => { seen.removeEventListener("resize", fit); document.documentElement.style.removeProperty("--counter-height"); };
  }, []);

  const go = useCallback((next: Place, text = "") => { setPlace(next); setTyped(text); setWrong(null); if (next.at !== "words" && next.at !== "check") setWords(null); if (next.at !== "code") setLink(null); }, []);

  // Back on a phone goes home, instead of closing the shop.
  const away = place.at !== "home";
  useEffect(() => {
    const inside = Boolean((history.state as { away?: true } | null)?.away);
    if (away && !inside) history.pushState({ ...history.state, away: true }, "");
    else if (!away && inside) history.back();
    const back = () => { if (!(history.state as { away?: true } | null)?.away && away) { tools.current?.cash.clear(); go(HOME); } };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [away, go]);

  const showCode = async (from: Shop, number: number) => {
    const [{ prepare }, { encodePairing, listeningKey }, { seedOf }] = await Promise.all([import("@/lib/counter/coin"), import("@/lib/shop/keys"), import("@/lib/owner/words")]);
    await prepare();
    const counter = from.counters.find((c) => c.number === number)!;
    return `${location.origin}/counter#${encodePairing({ number, name: counter.name, key: listeningKey(await seedOf(from.secret), number) })}`;
  };
  /** Makes the code before the counter is saved, so a counter never exists without a way to show it. */
  const give = async (made: { shop: Shop; counter: { number: number } }) => {
    const text = await showCode(made.shop, made.counter.number);
    await change(made.shop);
    void navigator.storage?.persist?.().catch(() => false);
    go({ at: "code", number: made.counter.number });
    setLink(text);
  };

  const price = async (text: string) => {
    const t = tools.current;
    if (!t) return;
    const to = t.readAddress(text);
    if (to === "empty") return;
    if (to === "wrong") return setWrong("That isn’t a wallet address. It starts with 0x and has 42 characters.");
    if (to === "typo") return setWrong("One character looks wrong. Copy it again.");
    setWrong(null);
    void t.cash.ask(t.pick(t.till.getState().takings), to);
  };

  const run = async (action: Action) => {
    switch (action.do) {
      case "start": return go({ at: "add" }, "Front counter");
      case "add": return go({ at: "add" });
      case "restore": return go({ at: "restore" });
      case "home": tools.current?.cash.clear(); return go(HOME);
      case "payments": case "who": return go({ at: action.do });
      case "counter": return go({ at: "counter", number: action.number });
      case "ask-replace": return go({ at: "replace", number: action.number });
      case "home-screen": return offer === "ask" ? home.current?.ask() : go({ at: "home-screen" });
      case "look": return tools.current?.till.look();
      case "reload": return location.reload();
      case "make": {
        const [{ addCounter, newShop }, { newSecret }] = await Promise.all([import("@/lib/owner/shop"), import("@/lib/owner/words")]);
        return give(addCounter(kept.current ?? newShop(newSecret()), typed));
      }
      case "replace": { const { replacePhone } = await import("@/lib/owner/shop"); return give(replacePhone(kept.current!, action.number)); }
      case "open-here": return void (link && window.open(link, "_blank", "noopener"));
      case "words": { const { toWords } = await import("@/lib/owner/words"); go({ at: "words" }); return setWords(await toWords(kept.current!.secret)); }
      case "written": asked.current = pickTwo(); return ask(asked.current[0]);
      case "pick": {
        if (place.at !== "check" || !words) return;
        if (action.word !== words[place.nth - 1]) return setPlace({ ...place, missed: action.word });
        if (place.nth === asked.current[0]) return ask(asked.current[1]);
        await change({ ...kept.current!, safe: true });
        return go(HOME);
      }
      case "open-shop": {
        const { fromWords } = await import("@/lib/owner/words"), read = await fromWords(typed);
        if ("wrong" in read) return setWrong(`“${read.wrong[0]}” isn’t one of the words. Check the spelling.`);
        if ("count" in read) return setWrong(read.count < 12 ? `That’s ${read.count} of 12 words.` : `That’s ${read.count} words. There should be 12.`);
        if ("mixed" in read) return setWrong("Those words don’t fit together. Check their order.");
        await change({ secret: read.secret, counters: [], since: 0, safe: true, restored: true });
        return go(HOME);
      }
      case "cash": { tools.current?.cash.clear(); go({ at: "cash" }); void import("@/lib/pay/wallets").then(({ findWallets }) => findWallets(setWallets)); return; }
      case "price": return price(typed);
      case "wallet": {
        const found = wallets.find((one) => one.id === action.id);
        if (!found) return;
        const wallet: Wallet = (await import("@/lib/pay/wallets")).ask(found), address = await wallet.address().catch((error) => { if (code(error) !== 4001) setWrong("That wallet didn’t answer."); return undefined; });
        if (!address) return;
        setTyped(address);
        return price(address);
      }
      case "go": return tools.current?.cash.go();
    }
  };
  const ask = async (nth: number) => {
    const { decoys } = await import("@/lib/owner/words"), right = words![nth - 1];
    const choices = [right, ...decoys(right, 3)].sort();
    setPlace({ at: "check", nth, choices, missed: null });
  };
  const act = (action: Action) => { if (busy) return; setBusy(true); run(action).catch(() => setFailed(true)).finally(() => setBusy(false)); };

  const page: Page = { shop, place, till, cash, typed, wrong, words, wallets: wallets.map(({ id, name }) => ({ id, name })), failed, busy, offer };
  return <OwnerScreen view={viewOf(page, now)} code={link} typed={typed} onType={(text) => { setTyped(text); setWrong(null); }} onAction={act} />;
}

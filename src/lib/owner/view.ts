import { money } from "../money";
import type { Offer } from "../home-screen";
import type { Sign } from "../studs/raster";
import type { CashState, CashWhy } from "./cash";
import { MOST_COINS, pickCoins, sum } from "./cash-out";
import type { Taking } from "./ledger";
import { split } from "./words";
import { NAME_LENGTH, type Counter } from "./shop";
import type { TillState } from "./till";

export type Action =
  | { do: "start" | "restore" | "home" | "add" | "payments" | "who" | "words" | "written" | "make" | "open-shop" | "open-here" | "cash" | "price" | "go" | "reload" | "look" | "home-screen" }
  | { do: "counter" | "ask-replace" | "replace"; number: number }
  | { do: "pick"; word: string }
  | { do: "wallet"; id: string }
  | { do: "link"; to: string };
export type Button = { label: string; action: Action; main?: boolean; off?: boolean };
export type Row = { id: string; label: string; note: string; amount?: string; /** An object lies in the row's hollow. */ word?: string | null; /** Draws the row's own sign instead of a hollow. */ mark?: "plus" | "stop" | "who" | "hidden" | "home"; action?: Action };
export type Field = { kind: "name" | "address" | "words"; label: string; hint: string; max?: number };

/** Where the owner is. Everything else on screen follows from what the phone knows. */
export type Place =
  | { at: "home" | "add" | "payments" | "who" | "words" | "restore" | "cash" | "home-screen" }
  | { at: "code" | "counter" | "replace"; number: number }
  | { at: "check"; nth: number; choices: string[]; missed: string | null };

export type Page = {
  /** Undefined while the phone looks for its shop. Null when it has none. */
  shop: { counters: Counter[]; safe: boolean; restored?: boolean } | null | undefined;
  place: Place; till: TillState; cash: CashState;
  /** What is typed on this screen, and what is wrong with it. */
  typed: string; wrong: string | null;
  /** The twelve words, only while they are on screen. */
  words: string[] | null;
  wallets: { id: string; name: string }[];
  failed: boolean; busy: boolean;
  /** Whether this page can go on the home screen. */
  offer?: Offer;
};

/** One coin on the tray. It keeps its id from landing to leaving, so it is always the same object on screen. */
export type Lying = { id: string; word: string | null };

export type View = {
  /** Only a wide screen has room for the tray here: a phone gives it all to the list. */
  aside?: boolean;
  key: string; status: string; ground: "asleep" | "listening" | "checking" | "stop" | "deaf";
  /** A large raised figure. It is money unless `count` says it is only a number. */
  amount: string | null; count: boolean;
  /** What lies on the owner's tray, newest first. Null hides the tray. */
  tray: Lying[] | null; trayState: "resting" | "lifted" | "gone";
  sign: Sign | null; code: boolean;
  headline?: string; message: string; detail?: string;
  field: Field | null; wrong: string | null; words: string[] | null; picks: { label: string; action: Action }[];
  rows: Row[]; buttons: Button[];
};

/** How many objects the tray holds before the older ones are left out. */
export const TRAY = 12;
/** Not reading the chain for this long is worth saying. */
const STALE_MS = 45_000;

const none: Omit<View, "key" | "status" | "message"> = { ground: "listening", amount: null, count: false, tray: null, trayState: "resting", sign: null, code: false, field: null, wrong: null, words: null, picks: [], rows: [], buttons: [] };
const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const lay = (coins: readonly Taking[]): Lying[] => coins.slice(0, TRAY).map(({ mark, word }) => ({ id: mark, word }));
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const payments = (n: number) => (n === 1 ? "1 payment" : `${n} payments`);
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const back: Button = { label: "Back", action: { do: "home" } };

const when = (at: number, now: number) => {
  const day = (t: number) => new Date(t).toDateString();
  return day(at) === day(now) ? clock(at) : `${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${clock(at)}`;
};

const CASH_WHY: Record<CashWhy, [string, string]> = {
  offline: ["We can’t get through.", "Your money hasn’t moved. Check your internet, then try again."],
  busy: ["AnomaPay is busy.", "Your money hasn’t moved. Try again in a moment."],
  changed: ["Not today.", "AnomaPay has changed something we haven’t checked, so this phone won’t sign. Your money hasn’t moved."],
  price: ["AnomaPay wants too much.", "Its fee is far above the usual 1 to 3 cents. Your money hasn’t moved."],
  small: ["Too little to cash out.", "AnomaPay’s fee would take all of it. Wait for another payment."],
};

/**
 * Who learns what from one payment. The object in the hollow means they can tell it was this shop's. Every line is
 * something the owner can check, on this phone or on the chain.
 */
export const who = (word: string): Row[] => [
  { id: "you", label: "You", note: "All of it. Only this phone can spend.", word },
  { id: "counter", label: "The counter’s phone", note: "Its own payments. It can’t spend.", word },
  { id: "customer", label: "Your customer", note: "What they paid, and which counter.", word },
  { id: "anomapay", label: "AnomaPay", note: "Each payment it makes a proof for.", word },
  { id: "chain", label: "Everyone else", note: "Who paid, and how much. Not your shop.", mark: "hidden" },
];

export function viewOf(page: Page, now: number): View {
  const { shop, place, till, cash } = page;
  if (page.failed) return { ...none, key: "stopped", status: "Stopped", ground: "deaf", sign: "stop", headline: "This page didn’t open.", message: "Your shop is still on this phone. Check your internet, then try again.", buttons: [{ label: "Try again", action: { do: "reload" }, main: true }] };
  if (shop === undefined) return { ...none, key: "opening", status: "Opening", ground: "asleep", message: "" };

  if (!shop && place.at === "restore") return {
    ...none, key: "restore", status: "Restore", amount: `${Math.min(99, split(page.typed).length)}/12`, count: true, headline: "Type your 12 words.", message: page.wrong ? "" : "In order, with spaces between them.", wrong: page.wrong,
    field: { kind: "words", label: "Your 12 words", hint: "apple river …" }, buttons: [back, { label: "Open my shop", action: { do: "open-shop" }, main: true, off: page.busy || !page.typed.trim() }],
  };
  if (place.at === "add" || (!shop && place.at !== "home")) return {
    ...none, key: "add", status: shop ? "New counter" : "New shop", sign: "stall", headline: "Name this counter.", message: "Customers see the name when they pay.", field: { kind: "name", label: "Counter’s name", hint: "Front counter", max: NAME_LENGTH },
    buttons: [back, { label: "Make its code", action: { do: "make" }, main: true, off: page.busy }],
  };
  if (!shop) return { ...none, key: "start", status: "Not set up", ground: "asleep", sign: "stall", headline: "Open your shop.", message: "This phone keeps your takings, privately, in AnomaPay. The phones on your counters can only listen.", ...(page.offer === "steps" && { detail: "On an iPhone, tap Share, then Add to Home Screen, and start from there." }), buttons: [{ label: "Restore", action: { do: "restore" } }, { label: "Start", action: { do: "start" }, main: true }] };

  const live = shop.counters.filter((c) => c.cut === null);
  const nameOf = (number: number) => shop.counters.find((c) => c.number === number)?.name ?? `Counter ${number}`;
  const here = till.takings.filter((one) => !one.spent);

  if (cash.at === "moving") {
    const line = { sending: "Handing it to AnomaPay.", pending: "AnomaPay has it.", validating: "AnomaPay is checking it.", proofGeneration: "AnomaPay is making the proof. Usually 15 to 30 seconds.", broadcast: "It’s going onto BNB Chain.", completed: "Making sure it arrived.", failed: "AnomaPay had a problem. Seeing where it is." }[cash.status];
    return { ...none, key: "cash-moving", status: "Leaving", ground: "checking", amount: money(cash.total), tray: cash.gone, trayState: "lifted", headline: "On its way.", message: cash.lost ? "We lost touch with AnomaPay. Still looking." : line, detail: "It can’t be paid twice, even if you close this page." };
  }
  if (cash.at === "done") return { ...none, key: "cash-done", status: "Cashed out", amount: money(cash.total), tray: cash.gone, trayState: "gone", sign: "stall", headline: "Cashed out.", message: `It’s in ${short(cash.to)}.`, buttons: [...(cash.tx ? [{ label: "See it", action: { do: "link", to: `https://bscscan.com/tx/${cash.tx}` } } satisfies Button] : []), { label: "Done", action: { do: "home" }, main: true }] };
  if (cash.at === "failed") return { ...none, key: "cash-failed", status: "Not moved", amount: money(sum(here)), tray: lay(here), headline: "It didn’t go through.", message: "Your money is still in the shop.", detail: "It’s safe to try again.", buttons: [back, { label: "Try again", action: { do: "cash" }, main: true }] };

  if (place.at === "cash") {
    const coins = pickCoins(here), rest = here.length - coins.length;
    const shown = { ...none, amount: money(sum(coins)), status: "Cash out" };
    if (cash.at === "pricing") return { ...shown, key: "cash-pricing", tray: lay(coins), headline: "One moment.", message: "Asking AnomaPay for its price.", buttons: [back] };
    if (cash.at === "blocked") { const [headline, message] = CASH_WHY[cash.why]; return { ...shown, key: `cash-${cash.why}`, sign: cash.why === "offline" ? "rings-off" : "stop", headline, message, buttons: [back, ...(cash.why === "small" ? [] : [{ label: "Try again", action: { do: "price" }, main: true } satisfies Button])] }; }
    if (cash.at === "ready") return {
      ...shown, key: "cash-ready", amount: money(sum(cash.coins) - cash.fee), tray: lay(cash.coins), headline: `Send it to ${short(cash.to)}?`, message: `${money(sum(cash.coins))}, less AnomaPay’s fee of ${money(cash.fee)}.`,
      detail: `BNB Chain will show this amount arriving there. Right after a sale, someone could connect the two.${rest > 0 ? ` These are your ${MOST_COINS} largest payments. ${rest} more can follow.` : ""}`,
      buttons: [back, { label: "Cash out", action: { do: "go" }, main: true }],
    };
    return {
      ...shown, key: "cash", tray: lay(coins), headline: "Where to?", message: page.wrong ? "" : "Any wallet that takes USDT on BNB Chain.", wrong: page.wrong, field: { kind: "address", label: "Wallet address", hint: "0x…" },
      picks: page.wallets.slice(0, 1).map(({ id, name }) => ({ label: `Use ${name}`, action: { do: "wallet", id } })), buttons: [back, { label: "Next", action: { do: "price" }, main: true, off: !page.typed.trim() }],
    };
  }

  if (place.at === "code") return {
    ...none, key: `code-${place.number}`, status: nameOf(place.number), code: true, headline: "Scan it with the spare phone.", message: "That phone will hear this counter. It can’t spend.",
    detail: "Anyone else who scans it hears it too.", buttons: [{ label: "Open it here", action: { do: "open-here" } }, { label: "Done", action: { do: "home" }, main: true }],
  };
  if (place.at === "counter" || place.at === "replace") {
    const mine = here.filter((one) => one.counter === place.number), name = nameOf(place.number);
    const shown = { ...none, amount: money(sum(mine)) };
    if (place.at === "replace") return { ...none, key: "replace", ground: "stop", status: name, sign: "rings-off", headline: "Cut off its phone?", message: "The old phone won’t hear anything paid to the new one.", detail: "It never could spend. What it took is still yours.", buttons: [{ label: "Cut it off", action: { do: "replace", number: place.number } }, { label: "Keep it", action: { do: "counter", number: place.number }, main: true }] };
    return { ...shown, key: "counter", status: "Counter", tray: lay(mine), headline: name, message: mine.length ? `${payments(mine.length)} waiting for you.` : "Nothing waiting here.", detail: "Lost its phone, or changing it? Cut the old one off.", buttons: [back, { label: "New phone", action: { do: "ask-replace", number: place.number } }] };
  }
  if (place.at === "words") return { ...none, key: "words", status: "Back up", headline: "Write these down.", message: "They open your shop on another phone. Anyone who reads them can take your money.", words: page.words, buttons: [{ label: "Later", action: { do: "home" } }, { label: "Written down", action: { do: "written" }, main: true }] };
  if (place.at === "check") return { ...none, key: `check-${place.nth}`, status: "Back up", amount: String(place.nth), count: true, headline: `Which is word ${place.nth}?`, message: place.missed ? "" : "Look at your paper.", wrong: place.missed ? `Not “${place.missed}”. Look at your paper again.` : null, picks: place.choices.map((word) => ({ label: word, action: { do: "pick", word } })), buttons: [{ label: "Show the words", action: { do: "words" } }] };
  if (place.at === "home-screen") return {
    ...none, key: "home-screen", status: "Home screen", sign: "share", headline: "Put it on your home screen.", message: "Tap Share, or ••• and then Share. Choose Add to Home Screen.",
    detail: shop.safe ? "Your iPhone starts that one empty. Open it, tap Restore, and type your 12 words." : "Your iPhone starts that one empty, so write down your 12 words first.",
    buttons: shop.safe ? [{ label: "Done", action: { do: "home" }, main: true }] : [back, { label: "See the words", action: { do: "words" }, main: true }],
  };
  if (place.at === "who") {
    const paid = till.takings.find((one) => one.word)?.word ?? "lemon";
    return { ...none, key: "who", status: "Privacy", headline: "Who sees a payment?", message: "", detail: "BNB Chain is public. AnomaPay hides which shop was paid.", tray: [{ id: "one", word: paid }], aside: true, rows: who(paid), buttons: [back] };
  }
  if (place.at === "payments") return {
    ...none, key: "payments", status: payments(till.takings.length), sign: till.takings.length ? null : "stall", headline: "Payments.", tray: here.length ? lay(here) : null, aside: true, message: till.takings.length ? "" : "None yet.",
    rows: till.takings.map((one) => ({ id: one.tag, label: one.word ? title(one.word) : "No word", note: `${nameOf(one.counter)}, ${when(one.at, now)}${one.spent ? ". Cashed out" : ""}`, amount: money(one.amount), word: one.word })), buttons: [back],
  };

  // Home.
  const stale = till.upTo === null ? till.lost : now - till.upTo > STALE_MS;
  const status = stale ? (till.upTo === null ? "No connection" : `Since ${clock(till.upTo)}`) : till.upTo === null ? (till.progress > 0 ? `Looking back ${Math.floor(till.progress * 100)}%` : "Looking") : "Listening";
  const rows: Row[] = [
    ...(shop.safe ? [] : [{ id: "words", label: "Back up your shop", note: "Lose this phone, lose the money.", mark: "stop", action: { do: "words" } } satisfies Row]),
    ...live.map((c): Row => {
      const all = till.takings.filter((one) => one.counter === c.number), mine = all.filter((one) => !one.spent);
      return { id: `c${c.number}`, label: c.name, note: all.length ? `Last paid ${when(all[0].at, now)}` : "Nothing paid yet", amount: money(sum(mine)), word: all[0]?.word ?? null, action: { do: "counter", number: c.number } };
    }),
    { id: "add", label: "Add a counter", note: "Give a spare phone its own code.", mark: "plus", action: { do: "add" } },
    ...(page.offer ? [{ id: "home-screen", label: "Put it on your home screen", note: "Opens like an app, even offline.", mark: "home", action: { do: "home-screen" } } satisfies Row] : []),
    { id: "who", label: "Who sees a payment?", note: "The public can’t tell it’s your shop.", mark: "who", action: { do: "who" } },
  ];
  return {
    ...none, key: "home", status, amount: money(sum(here)), tray: lay(here), rows,
    message: stale ? (till.upTo === null ? "Can’t reach BNB Chain. Trying again." : `Can’t reach BNB Chain. This is how it was at ${clock(till.upTo)}.`) : till.gap ? "An older payment may be missing. It’s safe, and we’re still looking." : here.length ? "" : till.upTo === null ? "" : "What your counters take lands here.",
    buttons: [{ label: "Payments", action: { do: "payments" } }, { label: "Cash out", action: { do: "cash" }, main: true, off: here.length === 0 }],
  };
}

import type { Hex } from "viem";
import { money, MOST, owed, tooMuch, typed } from "../money";
import type { Offer } from "../home-screen";
import type { Sign } from "../studs/raster";
import { isOpen, newest, paidSoFar, type Snapshot } from "./session";

/** How long a paid screen stays green. After that it is an earlier payment and must not pass for a new one. */
export const FRESH_MS = 30_000;
/** Money that landed longer ago than this is called old. */
const OLD_MS = 120_000;
/** How long the screen shows that it is trying again. */
const TRY_MS = 4000;

export type State =
  | "connecting" | "ready" | "entry" | "waiting" | "checking" | "stuck" | "cancelling" | "timed-out"
  | "heard" | "earlier" | "matched" | "short" | "extra" | "late" | "loose" | "foreign"
  | "deaf" | "missed" | "sound-off" | "drowsy" | "broken" | "unpaired" | "taken" | "elsewhere" | "home";

/** Asleep: not running yet. Checking: something is arriving, not paid. Paid: final. Stop: read before you hand over. Deaf: can't hear. */
export type Ground = "asleep" | "listening" | "checking" | "paid" | "stop" | "deaf";

export type Action =
  | { do: "new-sale" | "back" | "start-sale" | "sound-on" | "screen-only" | "clear-missed" | "retry" | "keep-counter" | "replace-counter" | "ask-cancel" | "keep" | "home" | "home-done" | "copy-link" | "paste-link" | "stay-on" | "reload" | "practice" }
  | { do: "cancel" | "show"; sale: string }
  | { do: "clear" | "accept-late"; tag: Hex }
  | { do: "match"; tag: Hex; sale: string };
export type Button = { label: string; action: Action; main?: boolean; off?: boolean };
export type Row = { id: string; label: string; amount: string; note: string; word: string | null; action?: Action };

export type View = {
  state: State;
  ground: Ground;
  /** Top right: what the counter is doing, in a word or two. */
  status: string;
  /** Always in the same place, whatever the state. */
  amount: string | null;
  quiet?: boolean;
  /** Something landed earlier and is on screen, but nothing new can be heard right now. */
  deaf?: boolean;
  word: string | null;
  stage: "none" | "list" | "keypad" | "code" | "near" | "object";
  /** The raised sign for a screen with no picture, and how much of it is filled. */
  sign: Sign | null;
  part?: number;
  saleId: string | null;
  /** The large statement when there is no picture to carry the meaning. */
  headline?: string;
  message: string;
  detail?: string;
  buttons: Button[];
  rows: Row[];
  /** Shown on every working screen when the counter has no voice. */
  mute: boolean;
  /** The payment on screen, if one is. */
  tag: Hex | null;
  /** Other payments still waiting to be seen. */
  more: number;
  /** When this view changes by itself, so the screen knows when to look again. */
  until: number | null;
};

/** What the screen adds on its own: whether staff are typing, and what they have typed. */
export type Local = {
  typing: string | null; asking: boolean;
  /** Whether this page can go on the home screen, and whether staff are being shown how. */
  offer?: Offer; showing?: boolean; copied?: boolean;
  /** Set while the phone won't promise to keep its screen on and nobody has seen to it. An iPhone's settings have other names. */
  drowsy?: "iphone" | "other" | null;
};

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const ago = (ms: number) => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "less than a minute ago";
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
};
/** How many earlier payments the list holds. */
const PAST = 50;
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The whole screen, worked out from what the counter knows. It holds no state of its own. */
export function viewOf(s: Snapshot, local: Local, now: number): View {
  const base = { amount: null, word: null, stage: "none", sign: null, saleId: null, buttons: [], rows: [], mute: s.sound === "screen-only" || s.sound === "off", tag: null, more: 0, until: null } satisfies Partial<View>;

  if (s.broken) return { ...base, state: "broken", ground: "deaf", sign: "stop", status: "Stopped", headline: "I can’t save.", message: s.broken, buttons: [{ label: "Try again", action: { do: "retry" }, main: true }] };

  // Something landed. It stays until staff clear it, even if the connection drops afterwards.
  // The one exception: once it is an earlier payment, not being able to hear matters more.
  const [notice, ...others] = s.notices;
  const old = notice?.outcome.kind === "heard" && now - notice.at >= FRESH_MS;
  if (notice && !(old && s.deafSince !== null)) {
    const { outcome, tag, at, landed: finalAt } = notice;
    // Whatever landed, staff must know when nothing new can be heard.
    const says = (status: string) => (s.deafSince === null ? status : "Not listening");
    const landed = { ...base, tag, deaf: s.deafSince !== null, more: others.length, amount: money(outcome.arrived) };
    const done: Button = { label: "Done", action: { do: "clear", tag }, main: true };
    if (outcome.kind === "heard") {
      const extra = outcome.extra > 0n ? `${money(outcome.extra)} USDT extra. The owner can return it.` : undefined;
      const paid = { ...landed, amount: money(outcome.total), word: title(outcome.sale.word), saleId: outcome.sale.id, stage: "object" as const, buttons: [done] };
      const age = now - at;
      if (notice.byHand) return { ...paid, state: "matched", ground: "listening", status: says("Matched by hand"), message: "Your staff matched this payment.", detail: extra ?? `It landed at ${clock(finalAt)} without a sale word.` };
      // Below zero, the phone's clock was set back. That must not keep an old payment green.
      if (age >= 0 && age < FRESH_MS) return { ...paid, state: "heard", ground: "paid", status: says(`Heard ${clock(at)}`), message: "Paid and final.", detail: extra, until: at + FRESH_MS };
      return { ...paid, state: "earlier", ground: "listening", status: says(`Heard ${clock(at)}`), message: `Paid ${ago(Math.max(0, age))}.`, detail: extra ?? "Not a new payment.", until: age < 0 ? null : at + (Math.floor(age / 60_000) + 1) * 60_000 };
    }
    // One number everywhere: the voice, this screen and the next one all say what to ask for.
    if (outcome.kind === "short") return {
      ...landed, amount: money(outcome.missing), state: "short", ground: "stop", sign: "part", part: Number((outcome.total * 1000n) / outcome.sale.due) / 1000, status: says("Not paid"), word: title(outcome.sale.word), saleId: outcome.sale.id, headline: "Not paid yet.",
      message: "That’s what is still to pay. Don’t hand it over.", detail: `${money(outcome.total)} of ${money(outcome.sale.due)} USDT has landed.`,
      buttons: [{ label: "Show the code again", action: { do: "clear", tag }, main: true }],
    };
    if (outcome.kind === "again") return {
      ...landed, state: "extra", ground: "stop", sign: "twice", status: says("Extra"), word: title(outcome.sale.word), saleId: outcome.sale.id, headline: "Already paid.",
      message: "This is a second payment for the same sale.", detail: "The owner can return it.", buttons: [done],
    };
    if (outcome.kind === "late") return {
      ...landed, state: "late", ground: "stop", sign: "clock", status: says("Late"), word: title(outcome.sale.word), saleId: outcome.sale.id, headline: "This sale was closed.",
      message: "The money is real. It came after the sale ended.", detail: `It landed at ${clock(finalAt)}.`,
      buttons: [{ label: "Accept it", action: { do: "accept-late", tag } }, { label: "Leave it", action: { do: "clear", tag }, main: true }],
    };
    if (outcome.kind === "foreign") return {
      ...landed, state: "foreign", ground: "stop", sign: "phones", status: says("Not mine"), word: title(outcome.word), headline: "Not this phone’s sale.",
      message: `${title(outcome.word)} wasn’t opened here. Don’t hand it over from this phone.`, detail: "Another phone may be this counter too. If that’s wrong, the owner can cut it off.", buttons: [done],
    };
    // Only sales it could have been for: a payment can't be for a sale that started after it landed.
    const fits = newest(s.sales.filter((sale) => isOpen(sale, now) && sale.openedAt <= finalAt));
    const stale = at - finalAt >= OLD_MS;
    return {
      ...landed, state: "loose", ground: "stop", sign: "question", status: says(stale ? "Old" : "No word"), headline: stale ? "An old payment." : "No sale word.",
      message: stale ? `It landed at ${clock(finalAt)}, with no sale word.` : "The money is real, but it isn’t tied to a sale.",
      ...(fits.length
        ? { stage: "list" as const, detail: "Ask who paid. Is it for one of these?", rows: fits.map((sale) => ({ id: sale.id, label: title(sale.word), amount: money(sale.due), note: "Not paid yet", word: sale.word, action: { do: "match" as const, tag, sale: sale.id } })), buttons: [{ ...done, label: "Leave it" }] }
        : { detail: "I’ve kept a record of it.", buttons: [done] }),
    };
  }

  if (s.deafSince !== null) {
    if (!s.heardOnce && !s.offline && now - s.deafSince < 20_000) return { ...base, state: "connecting", ground: "asleep", status: "Starting", headline: "Getting ready to listen.", message: "Not listening yet. This takes a few seconds.", until: s.deafSince + 20_000 };
    const trying = s.triedAt !== null && now - s.triedAt >= 0 && now - s.triedAt < TRY_MS;
    const again: Button = { label: trying ? "Trying…" : "Try again", action: { do: "retry" }, main: true, off: trying };
    const until = trying ? s.triedAt! + TRY_MS : null;
    if (s.place === "moved") return { ...base, state: "deaf", ground: "deaf", sign: "stop", status: `Since ${clock(s.deafSince)}`, headline: "AnomaPay has moved.", message: "I can’t hear payments at its new address yet. Take another kind of payment until I’m updated.", buttons: [{ label: "Look for an update", action: { do: "reload" }, main: true }] };
    if (s.paused || s.place === "off") return { ...base, state: "deaf", ground: "deaf", sign: "stop", status: `Since ${clock(s.deafSince)}`, headline: "AnomaPay is switched off.", message: "No payment can arrive until it’s back. Take another kind of payment.", buttons: [again], until };
    return { ...base, state: "deaf", ground: "deaf", sign: "rings-off", status: `Since ${clock(s.deafSince)}`, headline: "I can’t hear right now.", message: `${s.offline ? "This phone has no internet." : "Silence means nothing until I’m back."} Check the owner’s phone before you hand anything over.`, buttons: [again], until };
  }
  if (s.missed) return { ...base, state: "missed", ground: "stop", sign: "gap", status: "Was offline", headline: "I may have missed some.", message: `I couldn’t check from ${clock(s.missed.from)} to ${clock(s.missed.to)}.`, detail: "Ask the owner’s phone about payments in that time.", buttons: [{ label: "I’ve checked", action: { do: "clear-missed" }, main: true }] };

  if (local.showing) return {
    ...base, state: "home", ground: "listening", sign: "share", status: "Listening", headline: "Put me on the home screen.", message: "Tap Share, or ••• and then Share. Choose Add to Home Screen, open me from there, and close this page.",
    detail: local.copied ? "Copied. If I open without this counter, tap Paste link there." : "If I open without this counter, come back and copy its link.",
    buttons: [{ label: local.copied ? "Copied" : "Copy link", action: { do: "copy-link" }, off: local.copied }, { label: "Done", action: { do: "home-done" }, main: true }],
  };

  const sale = s.sales.find((x) => x.id === s.saleId);
  if (sale && local.typing === null) {
    const had = paidSoFar(sale, s.payments), left = had < sale.due ? sale.due - had : sale.due;
    const shown = { ...base, amount: owed(left), word: title(sale.word), saleId: sale.id };
    const near = s.checking.filter((c) => c.saleId === sale.id);
    const arriving = near.find((c) => !c.stuck) ?? near[0];
    const coming = near.reduce((sum, c) => sum + c.amount, 0n);
    const next: Button = { label: "Serve next", action: { do: "new-sale" } };
    if (arriving) return arriving.stuck
      ? { ...shown, state: "stuck", ground: "checking", status: "Checking", stage: "near", message: "Can’t confirm it yet. Wait.", detail: "Something arrived, but I need a second opinion.", buttons: [next] }
      : { ...shown, state: "checking", ground: "checking", status: "Checking", stage: "near", ...(coming < left ? { message: `Only ${money(coming)} is arriving.`, detail: "Not paid yet." } : { message: "Arriving. Not paid yet." }), buttons: [next] };
    if (!isOpen(sale, now)) return { ...shown, state: "timed-out", ground: "listening", sign: "clock", status: "Listening", headline: "This sale ran out of time.", message: had > 0n ? `Only ${money(had)} of ${money(sale.due)} USDT landed.` : "Nothing landed for it.", buttons: [{ label: "New sale", action: { do: "new-sale" }, main: true }] };
    if (local.asking) return { ...shown, state: "cancelling", ground: "listening", status: "Listening", headline: "Cancel this sale?", message: "If they’ve already sent it, keep waiting.", buttons: [{ label: "Cancel sale", action: { do: "cancel", sale: sale.id } }, { label: "Keep waiting", action: { do: "keep" }, main: true }] };
    return {
      ...shown, state: "waiting", ground: "listening", status: "Listening", stage: "code", message: had > 0n ? `${owed(left)} still to pay.` : "Nothing has landed yet.",
      detail: had > 0n ? `${money(had)} of ${money(sale.due)} USDT has landed.` : "Usually 12 to 40 seconds after they pay.",
      buttons: [{ label: "Cancel", action: { do: "ask-cancel" } }, next], until: sale.expiresAt + 1,
    };
  }

  if (local.typing !== null) return {
    ...base, state: "entry", ground: "listening", status: "Listening", amount: local.typing || "0", quiet: !local.typing, stage: "keypad", message: tooMuch(local.typing) ? `The most for one sale is ${money(MOST)}.` : "",
    buttons: [{ label: "Back", action: { do: "back" } }, { label: "Start sale", action: { do: "start-sale" }, main: true, off: typed(local.typing) === null }],
  };

  if (s.sound === "starting") return { ...base, state: "sound-off", ground: "stop", sign: "speaker", status: "Sound check", headline: "Testing my sound.", message: "You should hear “Sound check”.", mute: false, buttons: [{ label: "Screen only", action: { do: "screen-only" } }] };
  if (s.sound === "off") return {
    ...base, state: "sound-off", ground: "stop", sign: "speaker-off", status: "Sound off", headline: "My sound is off.", message: "I’m listening, but I can’t call out payments.", mute: false,
    buttons: [{ label: "Screen only", action: { do: "screen-only" } }, { label: "Turn sound on", action: { do: "sound-on" }, main: true }],
  };

  if (local.drowsy) return {
    ...base, state: "drowsy", ground: "stop", sign: "moon", status: "Listening", headline: "My screen may turn off.", message: "If it does, I stop listening. This phone won’t let me keep it on.",
    detail: local.drowsy === "iphone" ? "Plug it in and turn Low Power Mode off. In Settings, Display & Brightness, set Auto-Lock to Never." : "Plug it in and turn battery saver off. In its settings, set the screen timeout as long as it goes.",
    buttons: [{ label: "I’ve done that", action: { do: "stay-on" }, main: true }],
  };

  const open: Row[] = newest(s.sales.filter((x) => isOpen(x, now))).map((x) => ({ id: x.id, label: title(x.word), amount: money(x.due), note: s.checking.some((c) => c.saleId === x.id) ? "Arriving, not paid" : "Not paid yet", word: x.word, action: { do: "show", sale: x.id } }));
  const past: Row[] = [...s.payments].sort((a, b) => b.at - a.at).map((p) => {
    const of = s.sales.find((x) => x.id === p.saleId);
    return { id: p.tag, label: of ? title(of.word) : p.word ? title(p.word) : "No word", amount: money(p.amount), note: p.byHand ? `Heard ${clock(p.at)}, matched by hand` : p.word ? `Heard ${clock(p.at)}, another phone’s sale` : `Heard ${clock(p.at)}`, word: of?.paidAt ? of.word : null };
  });
  return { ...base, state: "ready", ground: "listening", status: "Listening", headline: "Ready.", message: open.length > 0 ? `${open.length === 1 ? "1 sale" : `${open.length} sales`} not paid yet.` : past.length > 0 ? "" : "Payments I hear will show here.", stage: "list", rows: [...open, ...past.slice(0, PAST)],
    // Only while setting up. Once it has work to do, the counter doesn't ask for anything.
    buttons: [...(local.offer && open.length + past.length === 0 ? [{ label: "Home screen", action: { do: "home" } } satisfies Button] : []), { label: "New sale", action: { do: "new-sale" }, main: true }] };
}

/** Screens for before the counter is running. */
const still = { amount: null, word: null, stage: "none", sign: null, saleId: null, message: "", buttons: [], rows: [], mute: false, tag: null, more: 0, until: null } satisfies Partial<View>;
export const STARTING: View = { ...still, state: "connecting", ground: "asleep", status: "Starting", headline: "Getting ready to listen.", message: "Not listening yet. This takes a few seconds." };
export const UNPAIRED: View = { ...still, state: "unpaired", ground: "asleep", sign: "scan", status: "Not set up", headline: "Set up this counter.", message: "On the owner’s phone, add a counter. Then scan its code with this phone’s camera.", buttons: [{ label: "Try a practice sale", action: { do: "practice" } }] };
export const BAD_PAIRING: View = { ...UNPAIRED, headline: "That code didn’t work.", message: "Show the code again on the owner’s phone, then scan it with this phone’s camera." };
/** The same on an iPhone's home screen, which shares nothing with Safari. The camera opens Safari, so the link has to be carried over. */
export const UNPAIRED_APP: View = { ...UNPAIRED, message: "Scan the owner’s code with this phone’s camera. On the page that opens, tap Home screen, then Copy link. Then come back here.", buttons: [{ label: "Paste link", action: { do: "paste-link" }, main: true }] };
export const BAD_PASTE: View = { ...UNPAIRED_APP, headline: "That isn’t a counter’s link." };
/** A link can be opened by anybody who gets hold of this phone, so it never replaces the shop's counter by itself. */
export const taken = (kept: string, fresh: string): View => ({
  ...still, state: "taken", ground: "stop", sign: "scan", status: "Wait", headline: `This phone is already ${kept}.`,
  message: fresh === kept ? "Someone opened a code for a different counter with the same name." : `Someone opened a code to make it ${fresh}.`,
  detail: `Only the owner should replace it. It would stop hearing payments to ${kept}.`,
  buttons: [{ label: "Replace it", action: { do: "replace-counter" } }, { label: "Keep it", action: { do: "keep-counter" }, main: true }],
});
export const ELSEWHERE: View = { ...still, state: "elsewhere", ground: "asleep", sign: "tabs", status: "Not listening", headline: "Already open in another tab.", message: "This counter is already listening there. Close that tab to use this one." };
export const failed = (message: string): View => ({ ...still, state: "broken", ground: "deaf", sign: "stop", status: "Stopped", headline: "I can’t start.", message, buttons: [{ label: "Try again", action: { do: "retry" }, main: true }] });

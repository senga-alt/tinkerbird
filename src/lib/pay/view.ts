import { money, owed } from "../money";
import type { SaleOffer } from "../shop/sale-link";
import type { Sign } from "../studs/raster";
import type { State as Payment, Why } from "./checkout";

/** Usually a payment is on the chain by now. */
const SLOW_MS = 40_000;

export type Action = { do: "pay" } | { do: "choose" } | { do: "back" } | { do: "copy" } | { do: "reload" } | { do: "use"; wallet: string } | { do: "go"; to: string };
export type Button = { label: string; action: Action; main?: boolean };

/**
 * What the customer sees. It is never green and never says "paid": only the counter can say that. The object rests here
 * until they pay, lifts off while the payment moves, and is gone once the money is. Then it lands on the counter.
 */
export type View = {
  key: string;
  status: string;
  amount: string | null;
  word: string | null;
  object: "resting" | "lifted" | "gone" | null;
  sign: Sign | null;
  moving: boolean;
  headline?: string;
  message: string;
  detail?: string;
  /** Things to pick from, in place of the picture. */
  picks: { id: string; name: string; action: Action }[];
  buttons: Button[];
};

export type Page = {
  /** Undefined while the link is still being read. Null when it isn't a whole one. */
  offer: SaleOffer | null | undefined;
  payment: Payment;
  fee: bigint;
  /** Null until this browser has been asked for its wallets. */
  wallets: { id: string; name: string }[] | null;
  apps: readonly { name: string; to: string }[];
  /** A phone can hand the page to a wallet app. A computer can't. */
  phone: boolean;
  choosing: boolean;
  copied: boolean;
  online: boolean;
  failed: boolean;
};

const title = (word: string) => word[0].toUpperCase() + word.slice(1);
const none: Omit<View, "key" | "status" | "message"> = { amount: null, word: null, object: null, sign: null, moving: false, picks: [], buttons: [] };
const again: Button = { label: "Try again", action: { do: "pay" }, main: true };

const WHY: Record<Exclude<Why, "usdt" | "bnb">, { headline: string; message: string; button?: Button }> = {
  refused: { headline: "You cancelled.", message: "Nothing was paid." },
  network: { headline: "Wrong network.", message: "Switch your wallet to BNB Chain. Nothing was paid." },
  changed: { headline: "Not this way today.", message: "AnomaPay has changed something we haven’t checked, so we won’t ask you to sign. Pay the shop another way." },
  busy: { headline: "AnomaPay is busy.", message: "Nothing was paid. Try again in a moment." },
  offline: { headline: "We can’t get through.", message: "Nothing was paid. Check your internet, then try again." },
  closing: { headline: "Not enough time left.", message: "Nothing was paid. Ask the counter for a new code." },
  wallet: { headline: "Your wallet stopped.", message: "Nothing was paid. Open your wallet, then try again." },
};

export function viewOf(page: Page, now: number): View {
  const { offer, payment, wallets, fee } = page;
  if (page.failed) return { ...none, key: "stopped", status: "Stopped", sign: "stop", headline: "This page didn’t load.", message: "Check your internet, then try again.", buttons: [{ label: "Try again", action: { do: "reload" }, main: true }] };
  if (offer === undefined) return { ...none, key: "opening", status: "Opening", message: "" };
  if (offer === null) return { ...none, key: "broken", status: "No sale", sign: "scan", headline: "Scan the code again.", message: "This link is missing its sale.", detail: "Some wallets drop it. If that keeps happening, use the scanner inside your wallet app.", buttons: [{ label: "What is Tinkerbird?", action: { do: "go", to: "/" } }] };

  const word = title(offer.word);
  const amount = owed(offer.left);
  const sale = { ...none, amount, word };
  const tx = "tx" in payment ? payment.tx : null;

  if (payment.at === "sent") return {
    ...sale, key: "sent", status: "Sent", object: "gone", sign: "speaker", headline: "Sent. Now listen.", message: `The counter says “${word}” when it’s final.`,
    detail: "Still silent after a minute? Show staff this transaction. Don’t pay again.",
    buttons: tx ? [{ label: "See the transaction", action: { do: "go", to: `https://bscscan.com/tx/${tx}` } }] : [],
  };

  if (payment.at === "moving") {
    const late = now - payment.since > SLOW_MS;
    const [headline, message] = {
      sending: ["Sending.", "Handing your payment to AnomaPay."],
      pending: ["On its way.", "AnomaPay has your payment."],
      validating: ["On its way.", "AnomaPay is checking your payment."],
      proofGeneration: ["Hiding the shop.", "AnomaPay is making the proof. Usually 10 to 25 seconds."],
      broadcast: ["Almost there.", "Your payment is going onto BNB Chain."],
      completed: ["Almost there.", "Making sure it’s on BNB Chain."],
      failed: ["Checking.", "AnomaPay had a problem. Seeing where your money is."],
    }[payment.status];
    const [slow, detail] = !page.online ? ["You’re offline.", "Your payment may still arrive, so don’t pay again."] : payment.lost ? ["We lost touch with AnomaPay.", "Your payment may still arrive, so don’t pay again."] : [message, late ? "Slower than usual. It may still arrive, so don’t pay again." : "Keep this page open."];
    return { ...sale, key: "moving", status: "Not there yet", object: "lifted", moving: true, headline, message: slow, detail };
  }

  if (offer.expiresAt <= now) return { ...sale, key: "closed", status: "Closed", sign: "clock", headline: "This sale has closed.", message: "Don’t pay it. Ask the counter for a new code." };

  if (payment.at === "failed") return { ...sale, key: "failed", status: "Not paid", object: "resting", headline: "It didn’t go through.", message: `Your ${amount} USDT never left your wallet.`, detail: "It’s safe to try again.", buttons: [again] };

  if (payment.at === "blocked") {
    const stuck = { ...sale, key: `blocked-${payment.why}`, status: "Not paid" };
    const total = owed(offer.left + fee);
    if (payment.why === "usdt") return { ...stuck, sign: "part", headline: "Not enough USDT.", message: `This wallet has ${money(payment.have ?? 0n)}. You need ${total}.`, detail: "It has to be USDT on BNB Chain.", buttons: [{ label: "Check again", action: { do: "pay" }, main: true }] };
    if (payment.why === "bnb") return { ...stuck, sign: "part", headline: "You need a little BNB.", message: "A cent’s worth is enough. BNB Chain charges it when you allow the payment.", buttons: [{ label: "Check again", action: { do: "pay" }, main: true }] };
    const { headline, message } = WHY[payment.why];
    const final = payment.why === "closing" || payment.why === "changed";
    return { ...stuck, object: payment.why === "refused" ? "resting" : null, sign: payment.why === "refused" ? null : payment.why === "closing" ? "clock" : payment.why === "offline" || payment.why === "busy" ? "rings-off" : "stop", headline, message, buttons: final ? [] : [payment.why === "network" ? { label: "Switch network", action: { do: "pay" }, main: true } : again] };
  }

  if (payment.at === "asking") {
    const [status, headline, message, detail] = {
      address: ["In your wallet", "Look at your wallet.", "It’s asking to connect.", "Connecting can’t move any money."],
      network: ["In your wallet", "Look at your wallet.", "It’s asking to switch to BNB Chain.", undefined],
      price: ["Not paid yet", "One moment.", "Checking your balance and AnomaPay’s fee.", undefined],
      allow: ["Step 1 of 2", "Look at your wallet.", `Allow ${owed(offer.left + fee)} USDT, and no more.`, "Nothing is paid yet. Signing comes next."],
      allowing: ["Step 1 of 2", "One moment.", "BNB Chain is noting what you allowed.", "Nothing is paid yet. Signing comes next."],
      sign: ["Last step", "Look at your wallet.", `Sign to pay ${owed(offer.left + fee)} USDT.`, fee > 0n ? `That includes AnomaPay’s fee of ${owed(fee)}.` : "AnomaPay’s fee is zero today."],
    }[payment.for] as [string, string, string, string | undefined];
    return { ...sale, key: `asking-${payment.for}`, status, object: "resting", headline, message, detail };
  }

  const minutes = Math.max(1, Math.floor((offer.expiresAt - now) / 60_000));
  const status = `Open ${minutes} min`;
  if (page.choosing) {
    const back: Button = { label: "Back", action: { do: "back" } };
    if (wallets?.length) return { ...sale, key: "wallets", object: "resting", status, headline: "Which wallet?", message: "", picks: wallets.map(({ id, name }) => ({ id, name, action: { do: "use", wallet: id } })), buttons: [back] };
    const copy: Button = { label: page.copied ? "Copied" : "Copy the link", action: { do: "copy" }, main: true };
    if (!page.phone) return { ...sale, key: "apps", status, sign: "scan", headline: "Pay with your phone.", message: "There’s no wallet in this browser. Scan the counter’s code with your phone.", buttons: [back, copy] };
    return { ...sale, key: "apps", object: "resting", status, headline: "Open it in your wallet.", message: "", picks: page.apps.map(({ name, to }) => ({ id: name, name, action: { do: "go", to } })), buttons: [back, copy] };
  }
  return {
    ...sale, key: "open", status, object: "resting", message: "Check that the counter shows this too.",
    detail: "BNB Chain will show your address and the amount, but not the shop. AnomaPay sees the payment.",
    buttons: wallets === null ? [] : [{ label: wallets.length ? `Pay ${amount} USDT` : "Choose your wallet", action: { do: wallets.length === 1 ? "pay" : "choose" }, main: true }],
  };
}

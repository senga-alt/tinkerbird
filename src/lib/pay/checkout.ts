import type { Address, Hex } from "viem";
import type { SaleOffer } from "../shop/sale-link";
import type { Draft } from "./payment";
import type { PayError, Status } from "./server";
import type { Chain, Wallet } from "./wallets";

/** A payment needs most of a minute. With less than this left, the money could land for a closed sale. */
export const ENOUGH_MS = 60_000;
const POLL_MS = 1000;
/** After a signature dies, this many more milliseconds of the chain's own time make sure no late block still used it. */
const GRACE_MS = 20_000;

/** Why the customer can't pay yet. Nothing has left the wallet in any of these. */
export type Why = "refused" | "network" | "usdt" | "bnb" | "changed" | "busy" | "offline" | "closing" | "wallet";

export type State =
  | { at: "open" }
  | { at: "asking"; for: "address" | "network" | "price" | "allow" | "allowing" | "sign" }
  | { at: "blocked"; why: Why; have?: bigint }
  /** Signed. From here on the customer must never be told to pay again until the chain says the money is still there. */
  | { at: "moving"; status: Status["status"] | "sending"; since: number; lost: boolean }
  | { at: "sent"; tx: Hex | null }
  /** It didn't go through, and the chain says the money never left. */
  | { at: "failed" };

/** Kept on the customer's phone, so a reload or a second scan carries on instead of paying twice. */
type Record = { from: Address; nonce: string; deadline: number; total: string; since: number; id: string | null; tx: Hex | null };
export type Keep = { read: () => Record | null; write: (record: Record | null) => void };

type Server = { settings: () => Promise<unknown>; quote: (payment: never) => Promise<bigint>; send: (payment: never) => Promise<string>; progress: (id: string) => Promise<Status> };
type Make = (offer: SaleOffer, from: Address, settings: never, fee: bigint, now: number) => Promise<Draft>;

export type Checkout = ReturnType<typeof createCheckout>;

/** One customer paying one sale. */
export function createCheckout({ offer, chain, server, make, keep, refused, now = Date.now, nap = (ms) => new Promise((next) => setTimeout(next, ms)) }: {
  offer: SaleOffer; chain: Chain; server: Server; make: Make; keep: Keep; refused: (error: unknown) => boolean; now?: () => number; nap?: (ms: number) => Promise<unknown>;
}) {
  let state: State = { at: "open" };
  let fee = 0n;
  let busy = false;
  let over = false;
  const watchers = new Set<() => void>();
  const set = (next: State) => { state = next; watchers.forEach((tell) => tell()); };
  const block = (why: Why, have?: bigint) => set({ at: "blocked", why, have });

  /** Follows a signed payment until the chain has the money, or never can. */
  async function follow() {
    for (let status: Status["status"] | "sending" = "sending"; !over; ) {
      const record = keep.read();
      if (!record) return set({ at: "open" });
      const answer = record.id ? await server.progress(record.id).catch(() => null) : null;
      if (over) return;
      if (answer) status = answer.status;
      if (answer?.transactionHash && !record.tx) keep.write({ ...record, tx: answer.transactionHash as Hex });
      const ended = status === "completed" || status === "failed" || !record.id || now() > record.deadline;
      // AnomaPay's server says how it is going. Only the chain says whether the money left.
      const answered = ended ? await chain.used(record.from, BigInt(record.nonce)).catch(() => null) : null;
      if (over) return;
      const tx = (answer?.transactionHash as Hex | undefined) ?? record.tx;
      if (answered?.used) return set({ at: "sent", tx });
      // It can't be taken any more if the server gave up before it reached the chain, or once the signature has died.
      if (answered && ((status === "failed" && !tx) || answered.at > record.deadline + GRACE_MS)) { keep.write(null); return set({ at: "failed" }); }
      set({ at: "moving", status, since: record.since, lost: record.id !== null && !answer });
      await nap(POLL_MS);
    }
  }

  /** Picks up a payment already signed on this phone, here or in another tab. */
  function resume(): boolean {
    const record = keep.read();
    if (!record) return false;
    set({ at: "moving", status: "sending", since: record.since, lost: false });
    void follow();
    return true;
  }

  async function pay(wallet: Wallet) {
    if (busy || state.at === "moving" || state.at === "sent" || resume()) return;
    busy = true;
    try {
      const late = () => offer.expiresAt - now() < ENOUGH_MS;
      if (late()) return block("closing");
      set({ at: "asking", for: "address" });
      const from = await wallet.address();
      if (!from) return block("refused");
      if ((await wallet.chainId()) !== 56) {
        set({ at: "asking", for: "network" });
        await wallet.useBnbChain();
        if ((await wallet.chainId()) !== 56) return block("network");
      }

      set({ at: "asking", for: "price" });
      const [settings, have, allowed] = await Promise.all([server.settings(), chain.usdt(from), chain.allowed(from)]);
      fee = 0n;
      for (let i = 0; i < 4; i += 1) {
        const wanted = await server.quote((await make(offer, from, settings as never, fee, now())).finish() as never);
        if (wanted <= fee) break;
        fee = wanted;
      }
      const total = offer.left + fee;
      if (have < total) return block("usdt", have);
      if (allowed < total) {
        if (!(await chain.canAffordToAllow(from))) return block("bnb");
        set({ at: "asking", for: "allow" });
        const hash = await wallet.allow(from, total);
        set({ at: "asking", for: "allowing" });
        if (!(await chain.done(hash)) || (await chain.allowed(from)) < total) return block("wallet");
      }
      if (late()) return block("closing");

      set({ at: "asking", for: "sign" });
      const draft = await make(offer, from, settings as never, fee, now());
      const signature = await wallet.sign(from, draft.toSign);
      // The wallet may have been left open for minutes. A signature for a sale that has closed is thrown away.
      if (late()) return block("closing");
      // Another tab got there first. This signature is thrown away.
      if (resume()) return;
      const record: Record = { from, nonce: String(draft.toSign.message.nonce), deadline: draft.deadline, total: String(draft.total), since: now(), id: null, tx: null };
      // Written down before it is sent. If the phone dies in between, the page still knows not to ask for a second payment.
      keep.write(record);
      set({ at: "moving", status: "sending", since: record.since, lost: false });
      try {
        keep.write({ ...record, id: await server.send(draft.finish(signature) as never) });
      } catch (error) {
        // Refused outright: the server never took it. Anything else is unclear, so the chain decides.
        if ((error as PayError).reason === "refused") { keep.write(null); return set({ at: "failed" }); }
      }
      void follow();
    } catch (error) {
      const { reason } = error as Partial<PayError>;
      block(refused(error) ? "refused" : reason === "changed" || reason === "busy" || reason === "offline" ? reason : reason === "refused" ? "busy" : "wallet");
    } finally {
      busy = false;
    }
  }

  return {
    getState: () => state,
    fee: () => fee,
    subscribe: (tell: () => void) => { watchers.add(tell); return () => void watchers.delete(tell); },
    resume,
    pay,
    back: () => { if (state.at === "blocked" || state.at === "failed") set({ at: "open" }); },
    stop: () => { over = true; },
  };
}

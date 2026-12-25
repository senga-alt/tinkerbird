import type { Address, Hex } from "viem";
import type { PayError, Settings, Status } from "../pay/server";
import { FEE_CAP, sum } from "./cash-out";
import type { Taking } from "./ledger";

/** The coins that leave, for the picture. */
type Gone = { id: string; word: string | null };
export type CashWhy = "offline" | "busy" | "changed" | "price" | "small";
export type CashState =
  | { at: "idle" }
  | { at: "pricing"; to: Address; coins: Taking[] }
  | { at: "ready"; to: Address; coins: Taking[]; fee: bigint }
  | { at: "blocked"; to: Address; why: CashWhy }
  | { at: "moving"; status: Status["status"] | "sending"; total: bigint; to: Address; since: number; lost: boolean; gone: Gone[] }
  | { at: "done"; total: bigint; to: Address; tx: Hex | null; gone: Gone[] }
  | { at: "failed" };

/** Kept on the phone, so a reload shows the same cash-out still on its way. */
export type CashRecord = { id: string | null; to: Address; total: string; gone: Gone[]; since: number };
export type CashKeep = { read: () => CashRecord | null; write: (record: CashRecord | null) => void };

const POLL_MS = 1000;
/** With no answer about it for this long, the coins are offered again. That is safe: each can only be spent once. */
const GIVE_UP_MS = 5 * 60_000;

/** One cash-out at a time, from asking the price to the money leaving the shop. */
export function createCash({ settings, price, build, send, progress, spent, isSpent, keep, now = Date.now, nap = (ms) => new Promise((next) => setTimeout(next, ms)) }: {
  settings: () => Promise<Settings>;
  price: (coins: Taking[], to: Address, settings: Settings) => Promise<bigint>;
  build: (coins: Taking[], to: Address, fee: bigint, settings: Settings) => Promise<unknown>;
  send: (payment: never) => Promise<string>;
  progress: (id: string) => Promise<Status>;
  /** Tells the takings that these coins are gone. */
  spent: (marks: string[]) => Promise<void>;
  /** Whether the chain already shows one of them as spent. */
  isSpent: (mark: string) => boolean;
  keep: CashKeep; now?: () => number; nap?: (ms: number) => Promise<unknown>;
}) {
  let state: CashState = { at: "idle" }, over = false, busy = false, turn = 0;
  const watchers = new Set<() => void>();
  const set = (next: CashState) => { state = next; watchers.forEach((tell) => tell()); };

  async function follow() {
    for (let status: Status["status"] | "sending" = "sending"; !over; await nap(POLL_MS)) {
      const record = keep.read();
      if (!record) return set({ at: "idle" });
      const answer = record.id ? await progress(record.id).catch(() => null) : null;
      if (over) return;
      if (answer) status = answer.status;
      const total = BigInt(record.total), gone = record.gone.some(({ id }) => isSpent(id));
      if (status === "completed" || gone) {
        await spent(record.gone.map(({ id }) => id));
        keep.write(null);
        return set({ at: "done", total, to: record.to, tx: (answer?.transactionHash as Hex | undefined) ?? null, gone: record.gone });
      }
      if (status === "failed" || (!answer && now() - record.since > GIVE_UP_MS)) { keep.write(null); return set({ at: "failed" }); }
      set({ at: "moving", status, total, to: record.to, since: record.since, lost: record.id !== null && !answer, gone: record.gone });
    }
  }

  return {
    getState: () => state,
    subscribe: (tell: () => void) => { watchers.add(tell); return () => void watchers.delete(tell); },
    /** Picks up a cash-out that was on its way when the page closed. */
    resume() { if (keep.read()) void follow(); },
    async ask(coins: Taking[], to: Address) {
      const mine = ++turn;
      set({ at: "pricing", to, coins });
      try {
        const fee = await price(coins, to, await settings());
        if (mine !== turn) return;
        if (fee > FEE_CAP) return set({ at: "blocked", to, why: "price" });
        set(sum(coins) <= fee ? { at: "blocked", to, why: "small" } : { at: "ready", to, coins, fee });
      } catch (error) {
        if (mine !== turn) return;
        const { reason } = error as Partial<PayError>;
        set({ at: "blocked", to, why: reason === "offline" || reason === "changed" ? reason : "busy" });
      }
    },
    async go() {
      if (state.at !== "ready" || busy) return;
      busy = true;
      const { to, coins, fee } = state;
      try {
        const payment = await build(coins, to, fee, await settings());
        const record: CashRecord = { id: null, to, total: String(sum(coins) - fee), gone: coins.map(({ mark, word }) => ({ id: mark, word })), since: now() };
        keep.write(record);
        set({ at: "moving", status: "sending", total: sum(coins) - fee, to, since: record.since, lost: false, gone: record.gone });
        try {
          keep.write({ ...record, id: await send(payment as never) });
        } catch (error) {
          if ((error as PayError).reason === "refused") { keep.write(null); return set({ at: "failed" }); }
        }
        void follow();
      } catch (error) {
        const { reason } = error as Partial<PayError>;
        set({ at: "blocked", to, why: reason === "offline" || reason === "changed" ? reason : "busy" });
      } finally {
        busy = false;
      }
    },
    clear() { if (state.at !== "moving") { turn += 1; set({ at: "idle" }); } },
    stop() { over = true; },
  };
}
export type Cash = ReturnType<typeof createCash>;

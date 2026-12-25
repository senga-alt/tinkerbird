import { NullifierKey, Resource } from "@anomaorg/arm-bindings";
import { normalizeHex } from "@anomaorg/anoma-app-sdk/primitives";
import { openCoin, prepare, type ChainLog, type Coin, type ListeningKey } from "../counter/coin";
import { confirmMany } from "../counter/confirm";
import { wordIn } from "../counter/sale";
import { listeningKey, ownerKeys } from "../shop/keys";
import { BLOCK_MS } from "../counter/listener";
import { FIRST_PAGE, lookBack, newestBlock, PAGE, patient, type Memory } from "./history";
import type { Ledger, Taking } from "./ledger";

/** How often the owner's phone looks for new payments while it is open. */
const LOOK_MS = 6000;
/** Nodes differ by a few blocks, so the last ones are always looked at again. */
const MARGIN = 40n;

export type TillState = {
  takings: Taking[];
  /** How much of the way back to now has been read, 0 to 1. */
  progress: number;
  /** When it last saw everything up to that moment. Null until it has. */
  upTo: number | null;
  /** The last look failed. */
  lost: boolean;
  /** A stretch of the past can't be read yet, so an older payment may be missing here. */
  gap: boolean;
};

const bare = (hex: string) => normalizeHex(hex).toLowerCase();

/** The number the chain shows when a coin is spent. Only the owner can work it out. */
export const spentMark = (encoded: Coin["encoded"], nk: Uint8Array<ArrayBuffer>) => bare(Resource.decode(encoded).nullifier(new NullifierKey(nk)).toHex());

/** Which of the shop's counters each payment was for. Every key is tried on every payment, here on the phone. */
export async function sortCoins(logs: readonly ChainLog[], keys: readonly { number: number; key: ListeningKey }[]): Promise<{ log: ChainLog; coin: Coin; counter: number }[]> {
  const mine = [];
  for (const log of logs) for (const { number, key } of keys) {
    const coin = await openCoin(log, key).catch(() => null);
    if (coin && !coin.problems.length) { mine.push({ log, coin, counter: number }); break; }
  }
  return mine;
}

/** Keeps the owner's takings up to date while the phone is open. It only reads. */
export function createTill({ seed, ledger, numbers, since, look = lookBack, newest = newestBlock, confirm = confirmMany, now = Date.now }: {
  seed: Uint8Array<ArrayBuffer>; ledger: Ledger;
  /** Every counter that may have taken money, phones that were cut off included. */
  numbers: () => readonly number[];
  /** When the shop began. Nothing on the chain before that can be its own. */
  since: number;
  look?: typeof lookBack; newest?: typeof newestBlock; confirm?: (logs: readonly ChainLog[]) => Promise<Set<ChainLog>>; now?: () => number;
}) {
  let state: TillState = { takings: [], progress: 0, upTo: null, lost: false, gap: false };
  const watchers = new Set<() => void>();
  const set = (change: Partial<TillState>) => { state = { ...state, ...change }; watchers.forEach((tell) => tell()); };
  const get = patient(), memory: Memory = { done: new Set(), live: 0n };
  /** Coins used up in what was read past a gap. A payment found later may be one of them. */
  const used = new Set<string>();
  let over = false, looking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const keys = new Map<number, ListeningKey>();
  const keyFor = (number: number) => { let key = keys.get(number); if (!key) keys.set(number, (key = listeningKey(seed, number))); return key; };

  const reload = async () => set({ takings: (await ledger.takings()).sort((a, b) => b.at - a.at) });

  async function round() {
    if (over || looking) return;
    looking = true;
    clearTimeout(timer);
    try {
      await prepare();
      const { nk } = ownerKeys(seed).nullifierKeyPair;
      const [tip, kept] = await Promise.all([newest(), ledger.covered()]);
      const start = tip - BigInt(Math.ceil((Math.max(0, now() - since) / BLOCK_MS) * 1.05)) - 1000n, oldest = FIRST_PAGE * PAGE;
      const from = kept !== undefined ? kept + 1n : start > oldest ? start : oldest;
      const first = tip - from;
      const everyone = numbers().map((number) => ({ number, key: keyFor(number) }));
      /** Just before the oldest payment that nobody vouches for yet. Reading goes on, but the next round starts there again. */
      let hold = tip - MARGIN;
      const end = hold;
      const whole = from > tip || (await look({
        from, tip, get, memory, stopped: () => over,
        take: async ({ payments, used: gone, time }, covered) => {
          gone.forEach((data) => used.add(data));
          const good = await confirm(payments);
          const mine = await sortCoins(payments.filter((log) => good.has(log)), everyone);
          const found = await Promise.all(mine.map(async ({ log, coin, counter }): Promise<Taking> => ({
            tag: coin.tag, tx: coin.tx, amount: coin.amount, counter, word: await wordIn(coin.seed), at: time(BigInt(log.blockNumber)), encoded: coin.encoded, mark: spentMark(coin.encoded, nk), spent: false,
          })));
          for (const log of payments) if (!good.has(log) && BigInt(log.blockNumber) <= hold) hold = BigInt(log.blockNumber) - 1n;
          const safe = covered === null || covered < hold ? covered : hold;
          await ledger.add(found, (mark) => [...used].some((data) => data.includes(mark)), safe !== null && safe >= from ? safe : null);
          if (found.length || gone.length) await reload();
          if (covered !== null && first > MARGIN * 4n) set({ progress: Number(((covered - from) * 1000n) / first) / 1000 });
          return payments.every((log) => good.has(log));
        },
      })) !== false;
      if (whole && hold === end) { used.clear(); memory.done.clear(); }
      if (!over) set({ progress: 1, upTo: now(), lost: false, gap: !whole });
    } catch {
      if (!over) set({ lost: true });
    } finally {
      looking = false;
      if (!over) timer = setTimeout(() => void round(), LOOK_MS);
    }
  }

  return {
    getState: () => state,
    subscribe: (tell: () => void) => { watchers.add(tell); return () => void watchers.delete(tell); },
    async start() { await reload(); await round(); },
    look: () => void round(),
    /** Coins just handed over to be spent are gone at once here, before the chain is read again. */
    async spent(marks: readonly string[]) { await ledger.add([], (mark) => marks.includes(mark), null); await reload(); },
    stop() { over = true; clearTimeout(timer); },
  };
}
export type Till = ReturnType<typeof createTill>;

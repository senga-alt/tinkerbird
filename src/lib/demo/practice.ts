import type { Hex } from "viem";
import { openBook } from "../counter/book";
import type { Coin, ListeningKey } from "../counter/coin";
import type { ListenerEvents } from "../counter/listener";
import { saleSeed } from "../counter/sale";
import { createSession, paidSoFar, type Session } from "../counter/session";
import { VoicePlayer } from "../voice/player";

/**
 * The real counter with a pretend chain, so anybody can try a whole sale on one phone. Its rules, screens and voice are
 * the counter's own. Only the payment is made up, and nothing here can take or send money: the address isn't one.
 */
const NAME = "tinkerbird-practice-", ADDRESS = "practice-counter";
/** About how long a payment is seen before two operators agree on it. */
const CHECK_MS = 2600;
const EARS = { feeds: ["practice"], caughtUp: true };

export type How = "full" | "part" | "loose" | "elsewhere";
export type Practice = { session: Session; level: () => number; pay: (how: How) => Promise<void>; unplug: (off: boolean) => void; close: () => void };

export async function practise(counter = "Practice counter", checkMs = CHECK_MS): Promise<Practice> {
  // Every visit has an empty book of its own, never a real counter's. Books that earlier visits left behind go now.
  // Nobody waits for that: one still open in another tab goes when that tab closes.
  void indexedDB.databases?.().then((all) => all.forEach(({ name }) => { if (name?.startsWith(NAME)) indexedDB.deleteDatabase(name); }), () => {});
  const name = NAME + crypto.randomUUID(), book = await openBook(name, ADDRESS);
  const voice = new VoicePlayer();
  let events: ListenerEvents | undefined;
  let unplugged = false, over = false;
  const session = createSession({
    name: counter, key: {} as ListeningKey, address: ADDRESS, book, voice, beat: async () => true,
    hear: (_, on) => { events = on; const soon = setTimeout(() => unplugged || on.onEars?.(EARS), 900); return () => clearTimeout(soon); },
  });
  await session.start();
  return {
    session,
    level: () => voice.level(),
    unplug(off) { unplugged = off; if (off) session.offline(); else session.online(); },
    close() { over = true; session.stop(); book.close(); indexedDB.deleteDatabase(name); },
    async pay(how) {
      const { sales, saleId, payments } = session.getSnapshot();
      const sale = sales.find((one) => one.id === saleId);
      if (!sale && (how === "full" || how === "part")) return;
      const left = sale ? sale.due - paidSoFar(sale, payments) : 2n * 10n ** 18n;
      const amount = how === "part" ? half(left) : left;
      const tag = `0x${crypto.randomUUID().replaceAll("-", "")}` as Hex;
      const seed = how === "elsewhere" ? await saleSeed({ nonce: crypto.getRandomValues(new Uint8Array(16)), due: amount, word: "duck" }, ADDRESS) : sale && how !== "loose" ? await saleSeed(sale, ADDRESS) : crypto.getRandomValues(new Uint8Array(32));
      const coin = { tag, tx: tag, amount, seed, problems: [] } as unknown as Coin;
      events?.onSeen?.(coin);
      await new Promise((done) => setTimeout(done, checkMs));
      if (over) return;
      await events?.onHeard({ coin, block: 1n, confirmation: { confirmed: true, by: [] }, live: true, age: 0 });
    },
  };
}

const CENT = 10n ** 16n;
/** Half a price, in whole cents. One cent has no half, so it pays a tenth of that. */
export const half = (left: bigint) => (left >= 2n * CENT ? (left / 2n / CENT) * CENT : left / 10n);

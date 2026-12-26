import type { Hex } from "viem";
import { BNB_USDT } from "../anoma/deployment";
import { encodeOffer } from "../shop/sale-link";
import { FALL_MS } from "../studs/field";
import { announcement } from "../voice/say";
import type { Spoken } from "../voice/player";
import { SALE_WORDS } from "../voice/words";
import type { Book, Notice } from "./book";
import type { ListeningKey } from "./coin";
import { BLOCK_MS, type Ears, type listen } from "./listener";
import type { Place } from "./pulse";
import { isDust, matchSale, type Payment, type Sale } from "./sale";

/** How long a sale waits for its money. */
export const SALE_MS = 15 * 60_000;
/** Words used this recently aren't given out again. */
const REST = 12;
const PULSE_MS = 4000;
/** How often to ask whether AnomaPay itself is switched off, in pulses. About once a minute. */
const PAUSE_EVERY = 15;
/** How often to ask where AnomaPay is, in pulses. About once an hour, or once a minute while the answer isn't "here". */
const PLACE_EVERY = 900;
/** A phone that slept longer than this has to catch up before it may say it is listening. */
export const NAP_MS = 5000;
const FULL = "This phone couldn’t save its records. Free some space, then try again.";

export type Checking = { tag: Hex; saleId: string | null; amount: bigint; stuck: boolean };

export type Snapshot = {
  counter: string;
  ears: Ears;
  /** Whether enough nodes are up to date. */
  pulse: boolean;
  /** AnomaPay has switched its contract off, so no payment can arrive. */
  paused: boolean;
  /** Where AnomaPay itself says it is. If it moved, payments go where this counter doesn't listen. */
  place: Place;
  /** The phone itself says it has no internet. */
  offline: boolean;
  /** When staff last asked it to try again. */
  triedAt: number | null;
  /** When the counter stopped hearing. Null while it can hear. */
  deafSince: number | null;
  /** False until the counter has been able to hear once since it was opened. */
  heardOnce: boolean;
  missed: { from: number; to: number } | null;
  sound: "off" | "starting" | "on" | "screen-only";
  sales: Sale[];
  payments: Payment[];
  /** The sale on screen. */
  saleId: string | null;
  /** False until the saved sales are read and the open one is back on screen. Until then, no sale doesn't mean none is open. */
  recalled: boolean;
  checking: Checking[];
  /** Newest first. */
  notices: Notice[];
  /** Set when the phone can't save. The counter must not go on as if nothing happened. */
  broken: string | null;
};

type Voice = {
  unlock: () => Promise<boolean>;
  preload: () => Promise<boolean>;
  ready: (clips: readonly string[]) => Promise<void>;
  say: (clips: readonly string[], text?: string, from?: number) => Promise<Spoken>;
};

export type Session = ReturnType<typeof createSession>;

/** One counter at work: it listens, writes down, speaks, and keeps what the screen needs to know. */
export function createSession({ name, key, address, book, voice, hear, beat, shut = async () => false, where = async () => "here", online = () => true, now = Date.now }: {
  name: string;
  key: ListeningKey;
  /** The counter's pay address, as text. It is part of every sale's secret tag. */
  address: string;
  book: Book;
  voice: Voice;
  hear: typeof listen;
  beat: () => Promise<boolean>;
  shut?: () => Promise<boolean>;
  where?: () => Promise<Place>;
  online?: () => boolean;
  now?: () => number;
}) {
  let state: Snapshot = {
    counter: name, ears: { feeds: [], caughtUp: false }, pulse: false, paused: false, place: "here", offline: !online(), triedAt: null, deafSince: now(), heardOnce: false, missed: null,
    sound: "off", sales: [], payments: [], saleId: null, recalled: false, checking: [], notices: [], broken: null,
  };
  const watchers = new Set<() => void>();
  const set = (change: Partial<Snapshot>) => {
    state = { ...state, ...change };
    const hears = state.ears.feeds.length > 0 && state.ears.caughtUp && state.pulse && !state.paused && state.place === "here";
    if (hears && (state.deafSince !== null || !state.heardOnce)) state = { ...state, deafSince: null, heardOnce: true };
    if (!hears && state.deafSince === null) state = { ...state, deafSince: now() };
    watchers.forEach((tell) => tell());
  };

  let stopListening = () => {};
  let pulseTimer: ReturnType<typeof setInterval> | undefined;
  let started = false;
  /** Goes up with every start and stop, so a start that was overtaken while it waited gives up. */
  let turn = 0;
  let doubt: Place | null = null;

  const reload = async () => {
    const [sales, payments, notices] = await Promise.all([book.sales(), book.payments(), book.notices()]);
    set({ sales, payments, notices });
  };

  const speak = async (clips: string[], text: string, from = 0) => {
    if (state.sound !== "on") return;
    if ((await voice.say(clips, text, from)) === "failed") set({ sound: "off" });
  };

  /** What a sale paid in full will need to say, unpacked ahead so that the chime can meet the object as it lands. */
  const prepare = (sale: Sale, arrived: bigint) => {
    void voice.ready(["call", ...announcement({ kind: "heard", sale, arrived, total: arrived, extra: 0n, payments: 1 }, BNB_USDT.tokenDecimals).clips]);
  };

  async function start() {
    if (started) return;
    started = true;
    await reload();
    set({ saleId: newest(state.sales.filter((s) => isOpen(s, now())))[0]?.id ?? null, recalled: true });
    await run();
  }

  /** Starts, or starts again after the phone slept. Everything since the last mark is looked up. */
  async function run() {
    const mine = ++turn;
    stopListening();
    stopListening = () => {};
    clearInterval(pulseTimer);
    set({ ears: { feeds: [], caughtUp: false }, pulse: false, checking: [] });
    const [since, known] = await Promise.all([book.mark(), book.known()]);
    // Waking up and getting the internet back often come together. Only the last start may listen.
    if (!started || mine !== turn) return;
    stopListening = hear(key, {
      onSeen: (coin) => {
        void matchSale(coin.seed, state.sales, address).then((sale) => {
          if (sale) prepare(sale, coin.amount);
          if (state.payments.some((p) => p.tag === coin.tag)) return;
          set({ checking: [...state.checking.filter((c) => c.tag !== coin.tag), { tag: coin.tag, saleId: sale?.id ?? null, amount: coin.amount, stuck: false }] });
        });
      },
      onWaiting: (coin) => set({ checking: state.checking.map((c) => (c.tag === coin.tag ? { ...c, stuck: true } : c)) }),
      onUnconfirmed: (coin) => set({ checking: state.checking.map((c) => (c.tag === coin.tag ? { ...c, stuck: true } : c)) }),
      onHeard: async ({ coin, live, age }) => {
        const at = now();
        // Written down first. If that fails nothing is said, and the listener brings the coin back later.
        const outcome = await book.record(coin, at, { live, age }).catch((error) => {
          set({ broken: FULL });
          throw error;
        });
        await reload();
        set({ checking: state.checking.filter((c) => c.tag !== coin.tag), broken: null });
        if (!outcome) return;
        if (isDust(outcome)) return;
        // Old money is shown, not called out, unless its sale is still open and someone is waiting for it.
        if (!live && outcome.kind !== "heard" && outcome.kind !== "short") return;
        const { clips, text } = announcement(outcome, BNB_USDT.tokenDecimals);
        // The chime means paid and nothing else. It sounds as the object touches down: its first ring comes 50 ms into the recording.
        void speak([outcome.kind === "heard" ? "call" : "wait", ...clips], text, outcome.kind === "heard" ? performance.now() + FALL_MS - 50 : 0);
      },
      onEars: (ears) => set({ ears }),
      onMissed: (from, to) => {
        const end = now() - 10_000 * BLOCK_MS;
        set({ missed: { from: Math.min(state.missed?.from ?? Infinity, end - Number(to - from) * BLOCK_MS), to: end } });
      },
      onCovered: (block) => void book.setMark(block).catch(() => {}),
    }, { since, known });
    let beats = 0, placeIn = 0;
    const locate = async () => {
      const found = await where().catch(() => null);
      if (mine !== turn) return;
      placeIn = found === "here" ? PLACE_EVERY : PAUSE_EVERY;
      if (!found || found === state.place) return void (doubt = null);
      // One odd answer isn't enough to send customers away. It is asked again at the next pulse.
      if (found !== "here" && doubt !== found) { doubt = found; placeIn = 0; return; }
      doubt = null;
      set({ place: found });
    };
    const check = async () => {
      if (beats++ % PAUSE_EVERY === 0) void shut().then((paused) => mine === turn && paused !== state.paused && set({ paused }), () => {});
      if (placeIn-- <= 0) { placeIn = PAUSE_EVERY; void locate(); }
      const pulse = await beat().catch(() => false);
      if (mine === turn && pulse !== state.pulse) set({ pulse });
    };
    void check();
    pulseTimer = setInterval(() => void check(), PULSE_MS);
  }

  let sleptAt: number | null = null;

  return {
    getSnapshot: () => state,
    subscribe: (tell: () => void) => { watchers.add(tell); return () => void watchers.delete(tell); },
    start,
    stop() { started = false; turn += 1; stopListening(); clearInterval(pulseTimer); },

    sleep: () => { sleptAt ??= now(); },
    wake: () => {
      const slept = sleptAt === null ? 0 : now() - sleptAt;
      sleptAt = null;
      if (started && slept > NAP_MS) void run();
    },
    /** The phone lost its internet. Sockets can take a while to notice, so they are dropped and opened again. */
    offline: () => { set({ offline: true }); if (started) void run(); },
    online: () => { set({ offline: false }); if (started) void run(); },
    /** Staff asked. The screen shows that it is trying, even when nothing comes of it. */
    retry: () => { set({ triedAt: now(), offline: !online() }); if (started) void run(); },

    /** Must be called from a tap, or the phone stays silent. */
    async turnSoundOn() {
      set({ sound: "starting" });
      const ready = await voice.unlock().catch(() => false);
      void voice.preload();
      const said = ready ? await voice.say(["call", "sound-check"], "Sound check.") : "failed";
      set({ sound: said === "failed" ? "off" : "on" });
      return said !== "failed";
    },
    screenOnly: () => set({ sound: "screen-only" }),

    async startSale(due: bigint) {
      const at = now();
      const busy = new Set([...state.sales].sort((a, b) => b.openedAt - a.openedAt).filter((s, i) => i < REST || isOpen(s, at)).map((s) => s.word));
      const free = SALE_WORDS.filter((word) => !busy.has(word));
      const pool = free.length ? free : SALE_WORDS;
      const word = pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length];
      const sale: Sale = { id: crypto.randomUUID(), nonce: crypto.getRandomValues(new Uint8Array(16)), word, due, openedAt: at, expiresAt: at + SALE_MS, closed: false, paidAt: null };
      try {
        await book.startSale(sale);
      } catch {
        // A sale that isn't written down can't be matched to its money, so don't show its code.
        return set({ broken: FULL });
      }
      await reload();
      set({ saleId: sale.id });
      prepare(sale, due);
    },
    showSale: (id: string | null) => set({ saleId: id }),
    async cancelSale(id: string) {
      await book.closeSale(id);
      await reload();
      if (state.saleId === id) set({ saleId: null });
    },
    /** Clears what just landed. A paid sale leaves the screen; a part-paid one goes back to waiting. */
    clear(tag: Hex) {
      const notice = state.notices.find((n) => n.tag === tag);
      if (!notice) return;
      const { outcome } = notice;
      const saleId = outcome.kind === "short" ? outcome.sale.id : outcome.kind === "heard" && state.saleId === outcome.sale.id ? null : state.saleId;
      set({ notices: state.notices.filter((n) => n.tag !== tag), saleId });
      // If it can't be saved it only comes back after a reload, which is the safe way round.
      void book.clear(tag).catch(() => {});
    },
    /** Staff accept late money for a sale that had closed. */
    async acceptLate(tag: Hex) {
      const at = now();
      await book.acceptLate(tag, at, at + SALE_MS);
      await reload();
    },
    /** Staff say which sale a payment without a word was for. */
    async matchByHand(tag: Hex, saleId: string) {
      await book.matchByHand(tag, saleId, now());
      await reload();
    },
    clearMissed: () => set({ missed: null }),

    /** What the sale's QR code holds. */
    offer(sale: Sale) {
      const left = sale.due - paidSoFar(sale, state.payments);
      return encodeOffer({ nonce: sale.nonce, due: sale.due, left: left > 0n ? left : sale.due, expiresAt: sale.expiresAt, word: sale.word, address, counter: name });
    },
  };
}

/** Sales come back from storage in no useful order. */
export const newest = (sales: readonly Sale[]) => [...sales].sort((a, b) => b.openedAt - a.openedAt);
export const isOpen = (sale: Sale, at: number) => !sale.closed && sale.paidAt === null && at <= sale.expiresAt;
export const paidSoFar = (sale: Sale, payments: readonly Payment[]) => payments.reduce((sum, p) => (p.saleId === sale.id ? sum + p.amount : sum), 0n);

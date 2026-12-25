import type { Hex } from "viem";
import { BNB_USDT, type Deployment } from "../anoma/deployment";
import { openCoin, PAYLOAD_EVENT, type ChainLog, type Coin, type ListeningKey } from "./coin";
import { askNode, confirmLog, type Confirmation } from "./confirm";

/** Live feeds that push events with no key. Run by different organisations. */
export const FEEDS = [
  { name: "publicnode", url: "wss://bsc-rpc.publicnode.com" },
  { name: "48 Club", url: "wss://rpc-bsc.48.club/ws/" },
] as const;

/** The only free node that lets a browser look back, and only this far (about 75 minutes). */
const HISTORY = { name: "publicnode", url: "https://bsc-rpc.publicnode.com" };
export const LOOK_BACK_BLOCKS = 10_000n;
const QUIET_MS = 15_000;
/** How often a feed is asked for its newest block. Being sent every block instead cost a phone half a gigabyte a day. */
const ASK_MS = 4000;
/** BNB Chain makes a block about this often. */
export const BLOCK_MS = 450;
/** A payment older than this isn't news, whichever way it got here. A feed can send old ones again. */
const NEWS_MS = 180_000;
/** Everything is checked again this often, in case a live feed quietly left something out. */
const LOOK_EVERY_MS = 60_000;
/** The mark stays this far behind the newest block, because nodes differ by a few blocks. */
const MARGIN = 50n;

/** `live` is false when a payment is old or was found by looking back. `age` is how long ago it became final, in ms, by the chain's own blocks. */
export type Heard = { coin: Coin; block: bigint; confirmation: Confirmation; live: boolean; age: number };
/** `caughtUp` is false while there may be payments from a gap that nobody has looked up yet. */
export type Ears = { feeds: string[]; caughtUp: boolean };
export type ListenerEvents = {
  /**
   * A genuine payment for this counter: checked, final, and vouched for by two operators. Fires once per coin.
   * If it fails, for example because the phone couldn't save the payment, the coin is looked up and tried again.
   */
  onHeard: (heard: Heard) => void | Promise<void>;
  /** A payment for this counter has just appeared and is being checked. Never a reason to speak. */
  onSeen?: (coin: Coin) => void;
  /** Seen, but too few operators vouch for it yet. Never a reason to speak. */
  onWaiting?: (coin: Coin, confirmation: Confirmation) => void;
  /** The counter stopped asking for now. The screen must say so. It tries again at the next look back. */
  onUnconfirmed?: (coin: Coin) => void;
  /** Something addressed to this counter that must not be trusted. */
  onRefused?: (coin: Coin) => void;
  /** Silence only means "nothing arrived" while a feed is alive and the counter is caught up. */
  onEars?: (ears: Ears) => void;
  /** Blocks too old to look up. Payments in them may have been missed, and the counter must say so. */
  onMissed?: (from: bigint, to: bigint) => void;
  /** Everything up to this block has been dealt with. Save it, and pass it back as `since` after a reload. */
  onCovered?: (block: bigint) => void;
};

type Options = {
  on?: Deployment;
  /** The last block this counter has dealt with. Payments after it are looked up. */
  since?: bigint;
  /** Coins already announced, so a reload never says the same payment twice. */
  known?: Iterable<Hex>;
  confirm?: (log: ChainLog) => Promise<Confirmation>;
  /** Extra rounds of asking, about a minute each. */
  retries?: number;
  ask?: typeof askNode;
};

const hex = (n: bigint): Hex => `0x${n.toString(16)}`;
const isHex = (value: unknown): value is Hex => typeof value === "string" && /^0x[0-9a-f]*$/i.test(value);
/** Feeds are strangers. Anything not shaped like an event is ignored, so it can't get in the way of the real one. */
const shaped = (log: Partial<ChainLog>): log is ChainLog =>
  isHex(log.address) && isHex(log.data) && isHex(log.transactionHash) && isHex(log.blockHash) && isHex(log.blockNumber) && log.blockNumber.length > 2 && log.blockNumber.length < 18 &&
  Array.isArray(log.topics) && log.topics.length > 1 && log.topics.every(isHex);

/** The rules for one event, apart from any network: open it, check it, have it confirmed, announce it once. */
export function createEar(key: ListeningKey, events: ListenerEvents, { on = BNB_USDT, known = [], confirm = confirmLog, retries = 30 }: Options = {}) {
  const announced = new Set<Hex>(known);
  const working = new Set<string>();
  /** Events not dealt with yet, by block. The counter's mark must not pass them. */
  const open = new Map<string, bigint>();

  async function hear(log: ChainLog, live = true) {
    if (!shaped(log)) return;
    const block = BigInt(log.blockNumber);
    // Keyed by the whole event and not only by the coin's id: a lying feed could otherwise send a
    // spoiled copy first and make the counter skip the real one.
    const event = `${log.address}:${log.transactionHash}:${log.topics[1]}:${log.blockHash}:${block}:${log.data}`.toLowerCase();
    if (working.has(event)) return;
    working.add(event);
    open.set(event, block);
    // Ask the nodes about every AnomaPay payment in exactly the same way, ours or not. Asking only about
    // our own would tell a node which payments belong to this shop.
    const opening = openCoin(log, key, on).catch(() => null);
    void opening.then((coin) => coin && !coin.problems.length && !announced.has(coin.tag) && events.onSeen?.(coin));
    let confirmation = await confirm(log);
    const coin = await opening;
    const ours = coin !== null && !announced.has(coin.tag);
    if (ours && coin.problems.length) events.onRefused?.(coin);
    // Nodes can all be down for a while. A payment that was seen is never dropped: it waits, unspoken.
    for (let round = 1; !confirmation.confirmed; round++) {
      if (round > retries) {
        working.delete(event);
        if (ours && !coin.problems.length) events.onUnconfirmed?.(coin);
        return;
      }
      if (ours && !coin.problems.length) events.onWaiting?.(coin, confirmation);
      confirmation = await confirm(log);
    }
    if (ours && !coin.problems.length && !announced.has(coin.tag)) {
      announced.add(coin.tag);
      try {
        const { final = block } = confirmation;
        const age = final > block ? Number(final - block) * BLOCK_MS : 0;
        await events.onHeard({ coin, block, confirmation, live: live && age < NEWS_MS, age });
      } catch {
        announced.delete(coin.tag);
        working.delete(event);
        return;
      }
    }
    open.delete(event);
  }

  /** The oldest block still waiting. Anything before `floor` can't be looked up any more, so it is let go. */
  const oldestOpen = (floor: bigint): bigint | undefined => {
    let oldest: bigint | undefined;
    for (const [event, block] of open) {
      if (block < floor) open.delete(event);
      else if (oldest === undefined || block < oldest) oldest = block;
    }
    return oldest;
  };
  return Object.assign(hear, { oldestOpen });
}

/** Listens to BNB Chain for one counter until the returned function is called. */
export function listen(key: ListeningKey, events: ListenerEvents, options: Options = {}): () => void {
  const { on = BNB_USDT, ask = askNode } = options;
  const hear = createEar(key, events, options);
  const alive = new Set<string>();
  const sockets = new Set<WebSocket>();
  let covered = options.since;
  let caughtUp = false;
  /** Goes up each time the last feed drops, so a look back that began before the drop can't end the gap. */
  let drops = 0;
  let stopped = false;
  let looking = false;
  let lookAgain = false;
  let nextLook: ReturnType<typeof setTimeout> | undefined;

  const tell = () => { if (!stopped) events.onEars?.({ feeds: [...alive], caughtUp }); };
  const take = (log: ChainLog, live: boolean) => void hear(log, live).catch(() => {});

  const setAlive = (name: string, up: boolean) => {
    if (alive.has(name) === up) return;
    if (up) alive.add(name);
    else alive.delete(name);
    if (!alive.size) { caughtUp = false; drops++; }
    tell();
  };

  /**
   * Looks up everything since the mark. Only this moves the mark, never a live feed: a feed can be connected
   * and still leave something out. If it fails, the mark stays where it was and the next look covers more.
   */
  const lookBack = async () => {
    if (stopped) return;
    if (looking) { lookAgain = true; return; }
    looking = true;
    clearTimeout(nextLook);
    let wait = LOOK_EVERY_MS;
    try {
      const live = alive.size > 0, before = drops;
      const tip = BigInt((await ask(HISTORY, "eth_blockNumber", [])) as Hex);
      const floor = tip > LOOK_BACK_BLOCKS ? tip - LOOK_BACK_BLOCKS : 0n;
      if (covered !== undefined) {
        const from = covered > floor ? covered : floor;
        const logs = (await ask(HISTORY, "eth_getLogs", [
          { address: on.adapter, topics: [PAYLOAD_EVENT], fromBlock: hex(from), toBlock: hex(tip) },
        ])) as ChainLog[];
        if (stopped) return;
        logs.forEach((log) => take(log, false));
        if (covered < floor) events.onMissed?.(covered, floor);
      }
      const settled = tip > MARGIN ? tip - MARGIN : 0n;
      const waiting = hear.oldestOpen(floor);
      covered = waiting !== undefined && waiting <= settled ? waiting - 1n : settled;
      if (stopped) return;
      events.onCovered?.(covered);
      if (live && drops === before && !caughtUp) { caughtUp = true; tell(); }
    } catch {
      wait = 5000;
    } finally {
      looking = false;
      if (!stopped) {
        if (lookAgain) { lookAgain = false; void lookBack(); }
        else nextLook = setTimeout(() => void lookBack(), wait);
      }
    }
  };

  const connect = (feed: (typeof FEEDS)[number], attempt = 0) => {
    if (stopped) return;
    const socket = new WebSocket(feed.url);
    sockets.add(socket);
    let last = Date.now();
    let newest = -1n;
    let good = false;
    // Without this a dead feed looks like a quiet day. Only a newer block counts as a sign of life.
    const watch = setInterval(() => {
      if (Date.now() - last > QUIET_MS) return socket.close();
      if (good && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "eth_blockNumber", params: [] }));
    }, ASK_MS);
    socket.onopen = () => {
      if (stopped) return socket.close();
      socket.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_subscribe", params: ["logs", { address: on.adapter, topics: [PAYLOAD_EVENT] }] }));
    };
    socket.onmessage = ({ data }) => {
      let message: { id?: number; result?: unknown; params?: { result?: Partial<ChainLog> & { removed?: boolean } } };
      try { message = JSON.parse(String(data)); } catch { return; }
      if (message.id === 2) {
        if (isHex(message.result) && BigInt(message.result) > newest) { newest = BigInt(message.result); last = Date.now(); }
        return;
      }
      if (message.id === 1) {
        if (!message.result) return socket.close();
        good = true;
        last = Date.now();
        setAlive(feed.name, true);
        void lookBack();
        return;
      }
      const result = message.params?.result;
      if (result?.topics && !result.removed) take(result as ChainLog, true);
    };
    socket.onerror = () => socket.close();
    socket.onclose = () => {
      clearInterval(watch);
      sockets.delete(socket);
      setAlive(feed.name, false);
      if (!stopped) setTimeout(() => connect(feed, good ? 0 : attempt + 1), Math.min(1000 * 2 ** attempt, 30_000));
    };
  };

  FEEDS.forEach((feed) => connect(feed));
  return () => {
    stopped = true;
    clearTimeout(nextLook);
    sockets.forEach((socket) => socket.close());
  };
}

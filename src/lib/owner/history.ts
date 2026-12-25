import type { Hex } from "viem";
import { BNB_USDT, type Deployment } from "../anoma/deployment";
import { PAYLOAD_EVENT, type ChainLog } from "../counter/coin";
import { askNode, type Operator } from "../counter/confirm";
import { BLOCK_MS } from "../counter/listener";

/**
 * Looking back over everything AnomaPay did on BNB Chain.
 *
 * A phone gets every shop's payments, all of them locked, and tries its own keys on each. AnomaPay runs an index that
 * answers "which are mine?", but it asks for a private key and would learn which payments are this shop's.
 *
 * Free nodes only go back 75 minutes, so our own site keeps the rest in pages of 5,000 blocks, about 37 minutes each.
 * A page is written while the node still remembers it. It is the same for everybody and never changes. Whoever serves
 * it sees that a phone is catching up, and nothing about whose it is.
 */
export type Block = bigint;
export const PAGE = 5000n;
/** Tinkerbird's own first page, 25 December 2026. No shop is older than this. */
export const FIRST_PAGE = 28_279n;

/** Lists the coins a payment used up and the ones it made. A coin whose number shows up here has been spent. */
export const EXECUTED_EVENT: Hex = "0x4ce7c1102060be4f28b229199140fdd5112d4214fe9541bc9b23541e4592cc32";

/** Answers for the last 75 minutes only, but is never behind. */
export const RECENT = { name: "publicnode", url: "https://bsc-rpc.publicnode.com" };
/** How far back it is asked. It refuses 12,000 blocks. */
export const REACH = 9500n;
/** For pages nobody wrote down in time, and the most blocks each will answer for. Both turn away anyone who asks quickly,
 * and Pocket often says nothing at all, so filling a gap can take a few tries. */
const ARCHIVES = [{ name: "thirdweb", url: "https://56.rpc.thirdweb.com", most: 1000n }, { name: "Pocket", url: "https://bsc.api.pocket.network", most: 500n }] as const;
const SLICE = 1000n;

/** How far behind the newest block a page must end before it is written down for good. */
export const SETTLED = 300n;

export type Seen = ChainLog & { blockTimestamp?: Hex };
export type Found = { payments: ChainLog[]; used: string[]; /** When a block was made, as well as we know. */ time: (block: Block) => number };
type Ask = typeof askNode;

const hex = (n: bigint): Hex => `0x${n.toString(16)}`;
const nap = (ms: number) => new Promise((next) => setTimeout(next, ms));

export const newestBlock = async (ask: Ask = askNode): Promise<Block> => BigInt((await ask(RECENT, "eth_blockNumber", [])) as Hex);

async function logsFrom(node: Operator, from: Block, to: Block, on: Deployment, ask: Ask): Promise<Seen[]> {
  const logs = await ask(node, "eth_getLogs", [{ address: on.adapter, topics: [[PAYLOAD_EVENT, EXECUTED_EVENT]], fromBlock: hex(from), toBlock: hex(to) }]);
  // An overloaded node says null. That isn't the same as "nothing happened".
  if (!Array.isArray(logs)) throw new Error("no answer");
  return logs as Seen[];
}

const sameLogs = (logs: readonly Seen[]) => logs.map((log) => `${log.transactionHash}:${log.logIndex}:${log.data}`).sort().join();

/** One slice of the past, from two archives in turn. It counts once two answers hold exactly the same events, so one node leaving something out isn't enough. */
async function readSlice(from: Block, to: Block, on: Deployment, ask: Ask, tries: number, pauseMs: number): Promise<Seen[]> {
  const answers = new Set<string>();
  for (let i = 0; i < tries; i += 1) {
    const archive = ARCHIVES[i % ARCHIVES.length]!, parts = [];
    for (let at = from; at <= to; at += archive.most) parts.push(logsFrom(archive, at, at + archive.most - 1n < to ? at + archive.most - 1n : to, on, ask));
    const logs = await Promise.all(parts).then((all) => all.flat(), () => null);
    if (logs) {
      const key = sameLogs(logs);
      if (answers.has(key)) return logs;
      answers.add(key);
    } else await nap(pauseMs);
  }
  throw new Error(`no two answers agree on blocks ${from} to ${to}`);
}

/** Writes a page, on our site. Only the fields a phone needs are kept. Null when it is too early to write it. */
export async function readPage(page: bigint, { on = BNB_USDT, ask = askNode, lanes = 2, tries = 14, pauseMs = 400 }: { on?: Deployment; ask?: Ask; lanes?: number; tries?: number; pauseMs?: number } = {}): Promise<Seen[] | null> {
  const start = page * PAGE, tip = await newestBlock(ask), out: Seen[][] = [];
  if (start + PAGE > tip - SETTLED) return null;
  const near = start > tip - REACH;
  if (near) out.push(await logsFrom(RECENT, start, start + PAGE - 1n, on, ask));
  const starts = near ? [] : Array.from({ length: Number(PAGE / SLICE) }, (_, i) => start + BigInt(i) * SLICE);
  await Promise.all(Array.from({ length: lanes }, async () => {
    for (let from; (from = starts.shift()) !== undefined; ) out.push(await readSlice(from, from + SLICE - 1n, on, ask, tries, pauseMs));
  }));
  return out.flat()
    .sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) || Number(BigInt(a.logIndex) - BigInt(b.logIndex)))
    .map(({ address, topics, data, transactionHash, logIndex, blockNumber, blockHash, blockTimestamp }) => ({ address, topics, data, transactionHash, logIndex, blockNumber, blockHash, ...(blockTimestamp && { blockTimestamp }) }));
}

/** A page from our site: a file if it came with the deployment, otherwise written on demand. */
export async function getPage(page: bigint): Promise<Seen[]> {
  const response = await fetch(`/past/${page}.json`, { signal: AbortSignal.timeout(40_000) });
  if (!response.ok) throw new Error(`page ${page}: ${response.status}`);
  return (await response.json()) as Seen[];
}

/** Which pages cover the past, and where the live end starts. Both are asked for whole, so a request says nothing about a shop. */
export function plan(from: Block, tip: Block): { pages: bigint[]; recent: Block } {
  const settled = (tip - SETTLED + 1n) / PAGE, first = from / PAGE;
  const pages = Array.from({ length: Math.max(0, Number(settled - first)) }, (_, i) => first + BigInt(i));
  const recent = settled * PAGE;
  // Nearly up to date: the live node alone still remembers everything since then.
  return from > tip - REACH + 500n ? { pages: [], recent: from } : { pages, recent };
}

/**
 * Pages, without waiting long for one that is slow or can't be had. It is left out for now and fetched in the background,
 * so one lost page never stands between the owner and today's money.
 */
export function patient(get: typeof getPage = getPage, { waitMs = 8000, laterMs = 1500, againMs = 60_000, most = 6, now = Date.now } = {}): typeof getPage {
  const ready = new Map<bigint, Seen[]>(), again = new Map<bigint, number>();
  let busy = 0, trouble = false;
  return async (page) => {
    const have = ready.get(page);
    if (have) { ready.delete(page); return have; }
    if (now() < (again.get(page) ?? 0) || busy >= most) throw new Error(`page ${page}: later`);
    busy += 1;
    again.set(page, Infinity);
    const load = get(page).then((logs) => { ready.set(page, logs); again.delete(page); return true; }, () => { again.set(page, now() + againMs); return false; }).finally(() => { busy -= 1; });
    trouble = !(await Promise.race([load, nap(trouble ? laterMs : waitMs).then(() => false)]));
    const logs = ready.get(page);
    if (!logs) throw new Error(`page ${page}: later`);
    ready.delete(page);
    return logs;
  };
}

/** What has been read past a missing page, so it isn't read again every time. */
export type Memory = { done: Set<bigint>; live: Block };

/**
 * Reads from `from` to the newest block, oldest first. `take` gets each batch with the last block up to which nothing is
 * missing, so a phone that is closed half way carries on from there. It says false to be given the batch again next time.
 * The answer is false if a page couldn't be had: everything else has still been read.
 */
export async function lookBack({ from, tip, take, stopped = () => false, on = BNB_USDT, ask = askNode, get = getPage, now = Date.now, lanes = 6, memory = { done: new Set(), live: 0n } }: {
  from: Block; tip: Block; take: (found: Found, covered: Block | null) => Promise<void | boolean>; stopped?: () => boolean; on?: Deployment; ask?: Ask; get?: typeof getPage; now?: () => number; lanes?: number; memory?: Memory;
}): Promise<boolean> {
  const { pages, recent } = plan(from, tip);
  let missing: bigint | null = null;
  const give = async (logs: readonly Seen[], end: Block) => {
    const wanted = logs.filter((log) => BigInt(log.blockNumber) >= from);
    const times = new Map(wanted.flatMap((log) => (log.blockTimestamp ? [[BigInt(log.blockNumber), Number(log.blockTimestamp) * 1000] as const] : [])));
    const read = now(), covered = missing === null ? end : missing * PAGE - 1n;
    return take({
      payments: wanted.filter((log) => log.topics[0] === PAYLOAD_EVENT),
      used: wanted.filter((log) => log.topics[0] === EXECUTED_EVENT).map((log) => log.data.toLowerCase()),
      time: (block) => times.get(block) ?? read - Number(tip - block) * BLOCK_MS,
    }, covered >= from ? covered : null);
  };
  const wanted = pages.filter((page) => !memory.done.has(page));
  for (let i = 0; i < wanted.length; i += lanes) {
    const batch = wanted.slice(i, i + lanes), answers = await Promise.allSettled(batch.map(get));
    if (stopped()) return true;
    const got = batch.filter((_, k) => answers[k]!.status === "fulfilled");
    missing ??= batch.find((page) => !got.includes(page)) ?? null;
    const kept = await give(answers.flatMap((one) => (one.status === "fulfilled" ? one.value : [])), (batch.at(-1)! + 1n) * PAGE - 1n);
    if (kept !== false) got.forEach((page) => memory.done.add(page));
  }
  if (stopped()) return true;
  const logs = await logsFrom(RECENT, memory.live > recent ? memory.live : recent, tip, on, ask);
  if (stopped()) return true;
  if ((await give(logs, tip)) !== false) memory.live = tip - SETTLED;
  return missing === null;
}

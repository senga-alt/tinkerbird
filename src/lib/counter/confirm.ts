import type { Hex } from "viem";
import type { ChainLog } from "./coin";

export type Operator = { name: string; url: string };

/** Each is run by a different organisation, answers browsers and needs no key (checked 2026-12-25). */
export const OPERATORS: readonly Operator[] = [
  { name: "BNB Chain", url: "https://bsc-dataseed.bnbchain.org" },
  { name: "48 Club", url: "https://rpc-bsc.48.club" },
  { name: "bloXroute", url: "https://bsc.rpc.blxrbdn.com" },
];

/**
 * For looking back. The nodes above forget a payment after about a week; these still answered for one 30 days old
 * (checked 2026-12-25), each run by a different organisation, with no key.
 */
export const KEEPERS: readonly Operator[] = [
  { name: "BNB Chain", url: "https://bsc-dataseed.bnbchain.org" },
  { name: "thirdweb", url: "https://56.rpc.thirdweb.com" },
  { name: "Sentio", url: "https://rpc.sentio.xyz/bsc" },
  { name: "Alchemy", url: "https://bnb-mainnet.g.alchemy.com/public" },
];

/** How many different operators must report the same payment, as final, before a counter speaks. */
export const NEEDED = 2;

type Receipt = { status: Hex; blockNumber: Hex; blockHash: Hex; logs: ChainLog[] };
type Ask = (operator: Operator, method: string, params: unknown[]) => Promise<unknown>;

let nextId = 1;
export const askNode: Ask = async ({ url }, method, params) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    signal: AbortSignal.timeout(6000),
  });
  const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message ?? "node error");
  return body.result ?? null;
};

const lower = (value: string) => value.toLowerCase();

/** The operator's newest final block, if it says the payment succeeded, holds this exact event, and can no longer be undone. */
async function vouches(operator: Operator, log: ChainLog, ask: Ask): Promise<bigint | null> {
  const [receipt, final] = (await Promise.all([
    ask(operator, "eth_getTransactionReceipt", [log.transactionHash]),
    ask(operator, "eth_getBlockByNumber", ["finalized", false]),
  ])) as [Receipt | null, { number?: Hex } | null];

  if (!receipt || !final?.number) return null;
  return holds(receipt, log, BigInt(final.number)) ? BigInt(final.number) : null;
}

/** Whether a receipt says this exact event happened, in a payment that succeeded and can no longer be undone. */
function holds(receipt: Receipt, log: ChainLog, final: bigint): boolean {
  if (receipt.status !== "0x1" || lower(receipt.blockHash) !== lower(log.blockHash)) return false;
  // A feed could send a real event with a false block number, to make an old payment look new.
  if (BigInt(receipt.blockNumber) !== BigInt(log.blockNumber)) return false;
  if (BigInt(receipt.blockNumber) > final) return false;
  return receipt.logs.some(
    (other) =>
      lower(other.address) === lower(log.address) &&
      lower(other.data) === lower(log.data) &&
      other.topics.map(lower).join() === log.topics.map(lower).join(),
  );
}

/**
 * The same check for many events at once, for looking back: which of them two operators vouch for. Every event is asked
 * about, never only our own, or a node would learn which payments belong to this shop. Throws if too few answer.
 */
export async function confirmMany(logs: readonly ChainLog[], { operators = KEEPERS, ask = askNode, lanes = 6 }: { operators?: readonly Operator[]; ask?: Ask; lanes?: number } = {}): Promise<Set<ChainLog>> {
  if (!logs.length) return new Set();
  const finals = await Promise.all(operators.map(async (operator) => ({ operator, final: BigInt(((await ask(operator, "eth_getBlockByNumber", ["finalized", false]).catch(() => null)) as { number?: Hex } | null)?.number ?? 0) })));
  const up = finals.filter(({ final }) => final > 0n);
  if (up.length < NEEDED) throw new Error("too few nodes answered");
  const byTx = Map.groupBy(logs, (log) => log.transactionHash);
  const jobs = [...byTx.entries()], good = new Set<ChainLog>();
  await Promise.all(Array.from({ length: lanes }, async () => {
    for (let job; (job = jobs.shift()); ) {
      const [tx, events] = job, votes = new Map<ChainLog, number>();
      let answers = 0;
      for (const { operator, final } of up) {
        if (answers >= NEEDED && events.every((log) => (votes.get(log) ?? 0) >= NEEDED)) break;
        const receipt = (await ask(operator, "eth_getTransactionReceipt", [tx]).catch(() => undefined)) as Receipt | null | undefined;
        if (receipt === undefined) continue;
        answers += 1;
        if (receipt) for (const log of events) if (holds(receipt, log, final)) votes.set(log, (votes.get(log) ?? 0) + 1);
      }
      if (answers < NEEDED) throw new Error("too few nodes answered");
      for (const log of events) if ((votes.get(log) ?? 0) >= NEEDED) good.add(log);
    }
  }));
  return good;
}

/** `final` is the newest final block any of them reported. It shows how old the payment is without trusting the phone's clock. */
export type Confirmation = { confirmed: boolean; by: string[]; final?: bigint };

/**
 * A single node can lie, lag or be on a fork, so its word is never enough. Asks every operator at once and
 * returns as soon as enough of them agree. Keeps asking until `patienceMs`, because finality takes about a second.
 */
export async function confirmLog(
  log: ChainLog,
  { operators = OPERATORS, ask = askNode, patienceMs = 60_000, pauseMs = 500 }: {
    operators?: readonly Operator[]; ask?: Ask; patienceMs?: number; pauseMs?: number;
  } = {},
): Promise<Confirmation> {
  const by = new Set<string>();
  const end = Date.now() + patienceMs;
  let newest: bigint | undefined;
  await new Promise<void>((done) => {
    let open = operators.length;
    for (const operator of operators) {
      void (async () => {
        while (by.size < NEEDED) {
          const final = await vouches(operator, log, ask).catch(() => null);
          if (final !== null) {
            if (newest === undefined || final > newest) newest = final;
            by.add(operator.name);
            break;
          }
          if (Date.now() + pauseMs > end) break;
          await new Promise((next) => setTimeout(next, pauseMs));
        }
        if (by.size >= NEEDED || --open === 0) done();
      })();
    }
  });
  return { confirmed: by.size >= NEEDED, by: [...by], final: newest };
}

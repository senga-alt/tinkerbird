import { decodeAbiParameters, isAddressEqual, toEventSelector, type Address, type Hex } from "viem";
import { BNB_USDT } from "../anoma/deployment";
import { openCoin, PAYLOAD_EVENT, prepare, PROBLEMS, type ChainLog, type Coin, type ListeningKey } from "../counter/coin";
import { askNode, confirmLog, KEEPERS } from "../counter/confirm";
import { BLOCK_MS } from "../counter/listener";
import { matchSale, wordIn, type Sale } from "../counter/sale";
import { decodePairing, payAddress } from "../shop/keys";

/**
 * One real payment, followed all the way through the landing page. It was made on 25 December 2026 from /pay, heard by a
 * counter, and cashed out from /owner. Nothing here is recorded: the visitor's browser reads it from BNB Chain again.
 */
export const PAID: Hex = "0x787b0180e2feb394c173fbfc6ac4e3bbed76a86f1fff559becda9625c21b76ff";
export const CASHED_OUT: Hex = "0x7cd416a34fdaa7c31b0588610a79f748efb6ea1e2f972c508e145f01696069ab";
export const scan = (tx: Hex) => `https://bscscan.com/tx/${tx}`;

/** That counter's listening key, given away on purpose. It can hear this one counter and spend nothing. */
const KEY = "1.1.P9r54HBYkCgZs6IIRgKfNWn8mG4bAP66pGUAY5sBBZU.4QHbP7bU9UpLFrMDv3w4oBUzpe2fLxkgWFwivk9R3n5NTobxgseypBdkpY4w7MuiXeExKGGcanKZi24fW126ej4U1yx9Uw2aVUv8NyuH1Pc1cf2cyfiyYjYYewfMkjY84i7GNpgvc7x5MYhctcq5cB9xg6kER6w1vSqpuvTignSTWTLPQ93UWWPp.RnJvbnQgY291bnRlcg";
/** The same event from a contract that isn't AnomaPay's: what a forger could put on the chain. */
const LOOKALIKE = "0x1111111111111111111111111111111111111111" as const;

export type Step = "reading" | "opening" | "asking";
export type Payment = {
  amount: bigint; word: string;
  /** When it was made, and by whom: both public. */
  at: number; payer: Address;
  /** Who vouched for it just now. */
  by: string[];
  /** The part of it that is locked, as the chain shows it. */
  locked: string;
  log: ChainLog; age: number;
};
type Ask = typeof askNode;
type Receipt = { blockNumber: Hex; logs: ChainLog[] };
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");

/** The first operator to answer. On a slow connection all of them can time out once, so they are asked twice. */
const any = async (method: string, params: unknown[], ask: Ask) => {
  const once = () => Promise.any(KEEPERS.map(async (one) => { const got = await ask(one, method, params); if (got === null) throw new Error("nothing"); return got; }));
  return once().catch(once);
};

/** Reads the payment, opens it with the listening key, and has two operators vouch for it: what a counter does. */
export async function hearIt(tell: (step: Step) => void = () => {}, { ask = askNode, patienceMs = 12_000 }: { ask?: Ask; patienceMs?: number } = {}): Promise<Payment> {
  tell("reading");
  const [receipt] = await Promise.all([any("eth_getTransactionReceipt", [PAID], ask) as Promise<Receipt>, prepare()]);
  tell("opening");
  const { key } = decodePairing(KEY);
  let found: { log: ChainLog; coin: Coin } | undefined;
  for (const log of receipt.logs.filter((one) => one.topics[0] === PAYLOAD_EVENT)) {
    const coin = await openCoin(log, key);
    if (coin && !coin.problems.length) found = { log, coin };
  }
  const word = found && (await wordIn(found.coin.seed));
  if (!found || !word) throw new Error("The payment couldn't be opened.");
  tell("asking");
  const [{ confirmed, by, final }, block] = await Promise.all([confirmLog(found.log, { ask, operators: KEEPERS, patienceMs }), any("eth_getBlockByNumber", [receipt.blockNumber, false], ask) as Promise<{ timestamp: Hex }>]);
  if (!confirmed || final === undefined) throw new Error("Too few operators answered.");
  // AnomaPay's relay sent the transaction. Who paid is in the USDT transfer inside it.
  const moved = receipt.logs.find((one) => one.topics[0] === TRANSFER && isAddressEqual(one.address, BNB_USDT.token));
  if (!moved?.topics[1]) throw new Error("No USDT moved.");
  const [, locked] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], found.log.data);
  return { amount: found.coin.amount, word, at: Number(block.timestamp) * 1000, payer: `0x${moved.topics[1].slice(-40)}`, by, locked: locked.slice(2), log: found.log, age: Number(final - BigInt(receipt.blockNumber)) * BLOCK_MS };
}

export type Refusal = { why: string; ms: number };
/** Sends the counter's own checks a copy from another contract. Throws if they ever accept it. */
export async function forge({ log }: Payment, { ask = askNode, key = decodePairing(KEY).key }: { ask?: Ask; key?: ListeningKey } = {}): Promise<Refusal> {
  const start = performance.now(), copy = { ...log, address: LOOKALIKE };
  const [coin, { confirmed }] = await Promise.all([openCoin(copy, key), confirmLog(copy, { ask, operators: KEEPERS, patienceMs: 0 })]);
  if (confirmed || !coin?.problems.length) throw new Error("A forged payment got through.");
  return { why: PROBLEMS[coin.problems[0]], ms: performance.now() - start };
}

/** Offers the real payment again for a new sale of `due`. Throws if it is ever taken for it. */
export async function repeat({ log, age }: Payment, due: bigint): Promise<Refusal> {
  const sale: Sale = { id: "new", nonce: crypto.getRandomValues(new Uint8Array(16)), word: "lemon", due, openedAt: Date.now(), expiresAt: Date.now() + 900_000, closed: false, paidAt: null };
  const start = performance.now(), { key } = decodePairing(KEY), coin = await openCoin(log, key);
  if (!coin || (await matchSale(coin.seed, [sale], payAddress(key)))) throw new Error("An old payment was taken for a new one.");
  return { why: `It was made for another sale, ${since(age)} ago.`, ms: performance.now() - start };
}

export const since = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000)), hours = Math.round(minutes / 60), days = Math.round(hours / 24);
  return minutes < 60 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : hours < 48 ? `${hours} hour${hours === 1 ? "" : "s"}` : `${days} days`;
};

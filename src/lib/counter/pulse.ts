import type { Hex } from "viem";
import { BNB_USDT, isHere, SERVER, type Whereabouts } from "../anoma/deployment";
import { askNode, NEEDED, OPERATORS, type Operator } from "./confirm";

/** A final block must have moved on within this long for an operator to count. BNB Chain makes about two a second. */
export const STALE_MS = 12_000;
/** Operators this far apart, by their own blocks' times, aren't both up to date. */
const APART_S = 10;

/** `paused()` on AnomaPay's contract. While it answers yes, nobody's payment can go through. */
const PAUSED = "0x5c975abb";

type Options = { operators?: readonly Operator[]; ask?: typeof askNode; clock?: () => number; chainId?: number };

/**
 * Tells whether the nodes that confirm payments are up to date. When they aren't, silence means nothing and
 * the counter has to say it can't hear. The phone's own date is never used, since it may be wrong.
 */
export function createPulse({ operators = OPERATORS, ask = askNode, clock = () => performance.now(), chainId = BNB_USDT.chainId }: Options = {}) {
  const right = new Set<string>();
  /** Operators that can't send a header alone, so they are asked for the whole block. */
  const whole = new Set<string>();
  const seen = new Map<string, { block: bigint; time: number; movedAt: number }>();

  const check = async (operator: Operator) => {
    if (!right.has(operator.name)) {
      if (Number(await ask(operator, "eth_chainId", [])) !== chainId) return;
      right.add(operator.name);
    }
    type Head = { number?: Hex; timestamp?: Hex } | null;
    let final: Head = null;
    // A header is a third of the size of a block, and this is asked all day.
    if (!whole.has(operator.name)) final = (await ask(operator, "eth_getHeaderByNumber", ["finalized"]).catch(() => null)) as Head;
    if (!final?.number || !final.timestamp) {
      final = (await ask(operator, "eth_getBlockByNumber", ["finalized", false])) as Head;
      if (!final?.number || !final.timestamp) return;
      whole.add(operator.name);
    }
    const block = BigInt(final.number);
    const before = seen.get(operator.name);
    if (!before || block > before.block) seen.set(operator.name, { block, time: Number(final.timestamp), movedAt: clock() });
  };

  /** Asks every operator once, then answers for this moment. */
  return async function beat(): Promise<boolean> {
    await Promise.allSettled(operators.map(check));
    const now = clock();
    const times = [...seen.values()].filter((s) => now - s.movedAt < STALE_MS).map((s) => s.time);
    return times.some((time) => times.filter((other) => other >= time && other - time <= APART_S).length >= NEEDED);
  };
}

/** Whether AnomaPay itself is switched off. It takes two operators to say so, like everything else. */
export async function isPaused({ operators = OPERATORS, ask = askNode, adapter = BNB_USDT.adapter }: Pick<Options, "operators" | "ask"> & { adapter?: string } = {}): Promise<boolean> {
  const answers = await Promise.allSettled(operators.map((operator) => ask(operator, "eth_call", [{ to: adapter, data: PAUSED }, "latest"])));
  return answers.filter((a) => a.status === "fulfilled" && typeof a.value === "string" && /^0x0*1$/.test(a.value)).length >= NEEDED;
}

/** "moved": AnomaPay now takes payments at contracts this counter doesn't listen to. "off": it takes none on BNB Chain. */
export type Place = "here" | "moved" | "off";

const read = async (): Promise<unknown> => {
  const response = await fetch(`${SERVER}/configuration/all`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`AnomaPay answered ${response.status}`);
  return response.json();
};

/**
 * Where AnomaPay says it is, from the settings its own app uses. Everybody is sent the same ones, so asking tells it
 * nothing about this shop. Throws when the answer makes no sense: not knowing isn't a reason to say it moved.
 */
export async function findPlace(settings: () => Promise<unknown> = read): Promise<Place> {
  type Chain = Partial<Whereabouts> & { chainId?: number; enabled?: boolean };
  const chains = ((await settings()) as { configurations?: Chain[] } | null)?.configurations;
  if (!Array.isArray(chains) || !chains.length) throw new Error("AnomaPay's settings can't be read");
  const live = chains.find((chain) => chain?.chainId === BNB_USDT.chainId);
  if (!live || live.enabled === false) return "off";
  const { protocolAdapterAddress, forwarderAddress, transferLogicVerifyingKey } = live;
  if (typeof protocolAdapterAddress !== "string" || typeof forwarderAddress !== "string" || typeof transferLogicVerifyingKey !== "string") throw new Error("AnomaPay's settings can't be read");
  return isHere({ protocolAdapterAddress, forwarderAddress, transferLogicVerifyingKey }) ? "here" : "moved";
}

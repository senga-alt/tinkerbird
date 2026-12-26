import { describe, expect, it } from "vitest";
import type { askNode } from "./confirm";
import { BNB_USDT } from "../anoma/deployment";
import { createPulse, findPlace, isPaused } from "./pulse";

const operators = ["a", "b", "c"].map((name) => ({ name, url: name }));
type Node = { chain?: string; block?: number; time?: number; down?: boolean };

function world(nodes: Record<string, Node>) {
  let now = 0;
  const ask: typeof askNode = async ({ name }, method) => {
    const node = nodes[name];
    if (node.down) throw new Error("down");
    if (method === "eth_chainId") return node.chain ?? "0x38";
    return node.block === undefined ? null : { number: `0x${node.block.toString(16)}`, timestamp: `0x${node.time!.toString(16)}` };
  };
  const beat = createPulse({ operators, ask, clock: () => now });
  return { beat, pass: (ms: number) => { now += ms; } };
}
const fresh = () => ({ block: 100, time: 5000 });

describe("whether silence can be trusted", () => {
  it("needs two up-to-date operators", async () => {
    expect(await world({ a: fresh(), b: fresh(), c: { down: true } }).beat()).toBe(true);
    expect(await world({ a: fresh(), b: { down: true }, c: { down: true } }).beat()).toBe(false);
  });
  it("doesn't count an operator on another chain or with no final block", async () => {
    expect(await world({ a: fresh(), b: { ...fresh(), chain: "0x61" }, c: {} }).beat()).toBe(false);
  });
  it("notices when every operator stops moving", async () => {
    const nodes = { a: fresh(), b: fresh(), c: fresh() };
    const { beat, pass } = world(nodes);
    expect(await beat()).toBe(true);
    pass(13_000);
    expect(await beat()).toBe(false);
    nodes.a = { block: 130, time: 5013 }; nodes.b = { block: 131, time: 5013 };
    expect(await beat()).toBe(true);
  });
  it("doesn't count one that is far behind, and isn't deafened by one with a wrong time", async () => {
    expect(await world({ a: fresh(), b: { block: 40, time: 4900 }, c: { down: true } }).beat()).toBe(false);
    expect(await world({ a: fresh(), b: fresh(), c: { block: 9999, time: 99_999 } }).beat()).toBe(true);
  });
});

describe("whether AnomaPay is switched off", () => {
  const word = (n: number) => `0x${String(n).padStart(64, "0")}`;
  const answers = (a: unknown, b: unknown, c: unknown) => isPaused({ operators, ask: async ({ name }) => { const said = { a, b, c }[name]; if (said === undefined) throw new Error("down"); return said; } });
  it("believes two operators, not one", async () => {
    expect(await answers(word(1), word(1), word(0))).toBe(true);
    expect(await answers(word(1), word(0), word(0))).toBe(false);
    expect(await answers(word(1), undefined, "0x")).toBe(false);
  });
});

describe("whether AnomaPay is still where we listen", () => {
  const ours = { chainId: 56, enabled: true, protocolAdapterAddress: BNB_USDT.adapter.toLowerCase(), forwarderAddress: BNB_USDT.forwarder, transferLogicVerifyingKey: BNB_USDT.transferLogic.slice(2) };
  const other = { ...ours, chainId: 8453, protocolAdapterAddress: `0x${"1".repeat(40)}` };
  const place = (...configurations: unknown[]) => findPlace(async () => ({ configurations }));
  it("knows its own contracts, however they are written", async () => {
    expect(await place(other, ours)).toBe("here");
  });
  it.each(["protocolAdapterAddress", "forwarderAddress"])("notices a new %s", async (name) => {
    expect(await place(other, { ...ours, [name]: `0x${"2".repeat(40)}` })).toBe("moved");
  });
  it("notices new transfer rules", async () => {
    expect(await place({ ...ours, transferLogicVerifyingKey: "3".repeat(64) })).toBe("moved");
  });
  it("notices when BNB Chain is switched off or gone", async () => {
    expect(await place({ ...ours, enabled: false })).toBe("off");
    expect(await place(other)).toBe("off");
  });
  it("doesn't take nonsense for a move", async () => {
    await expect(place()).rejects.toThrow();
    await expect(findPlace(async () => null)).rejects.toThrow();
    await expect(place({ ...ours, forwarderAddress: null })).rejects.toThrow();
  });
});

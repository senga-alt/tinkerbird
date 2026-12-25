import { describe, expect, it } from "vitest";
import type { askNode } from "./confirm";
import { createPulse, isPaused } from "./pulse";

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

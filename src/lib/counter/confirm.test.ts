import { describe, expect, it } from "vitest";
import receipt from "../../../tests/fixtures/real-payment.json";
import { PAYLOAD_EVENT, type ChainLog } from "./coin";
import { confirmLog, type Operator } from "./confirm";

const log = (receipt.logs as ChainLog[]).find((l) => l.topics[0] === PAYLOAD_EVENT)!;
const operators: Operator[] = ["a", "b", "c"].map((name) => ({ name, url: name }));
const final = { number: receipt.blockNumber };
const before = { number: `0x${(BigInt(receipt.blockNumber) - 1n).toString(16)}` };

type Answers = { receipt?: unknown; final?: unknown; down?: boolean };
const run = (answers: Record<string, Answers>, patienceMs = 30) =>
  confirmLog(log, {
    operators, patienceMs, pauseMs: 5,
    ask: async ({ name }, method) => {
      const a = answers[name];
      if (a.down) throw new Error("no answer");
      return method === "eth_getTransactionReceipt" ? ("receipt" in a ? a.receipt : receipt) : (a.final ?? final);
    },
  });
const changed = { ...receipt, logs: receipt.logs.map((l) => ({ ...l, data: "0x00" })) };

describe("asking more than one node", () => {
  it("confirms when two operators agree and the third is down", async () => {
    expect(await run({ a: {}, b: {}, c: { down: true } })).toEqual({ confirmed: true, by: ["a", "b"], final: BigInt(receipt.blockNumber) });
  });

  it.each<[string, Answers]>([
    ["has never seen it", { receipt: null }],
    ["is down", { down: true }],
    ["says the payment failed", { receipt: { ...receipt, status: "0x0" } }],
    ["has it in another block", { receipt: { ...receipt, blockHash: `0x${"1".repeat(64)}` } }],
    ["has different contents", { receipt: changed }],
    ["says it could still be undone", { final: before }],
  ])("stays silent when only one operator vouches and the rest: %s", async (_name, rest) => {
    expect(await run({ a: {}, b: rest, c: rest })).toMatchObject({ confirmed: false, by: ["a"] });
  });

  it("refuses a real event sent with a false block number, which could make an old payment look new", async () => {
    const ask = async (_o: Operator, method: string) => (method === "eth_getTransactionReceipt" ? receipt : { number: "0xfffffff" });
    const later = { ...log, blockNumber: `0x${(BigInt(log.blockNumber) + 1n).toString(16)}` as const };
    expect((await confirmLog(later, { operators, patienceMs: 30, pauseMs: 5, ask })).confirmed).toBe(false);
  });

  it("waits for the block to become final", async () => {
    let asked = 0;
    const result = await confirmLog(log, {
      operators, patienceMs: 500, pauseMs: 5,
      ask: async (_o, method) => (method === "eth_getTransactionReceipt" ? receipt : ++asked > 6 ? final : before),
    });
    expect(result.confirmed).toBe(true);
    expect(asked).toBeGreaterThan(6);
  });
});

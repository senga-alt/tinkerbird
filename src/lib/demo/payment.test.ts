import { describe, expect, it } from "vitest";
import { forge, hearIt, PAID, repeat, since, type Payment } from "./payment";
import { lockedText } from "./locked";
import real from "./paid.json";

const ask = (lies: Record<string, unknown> = {}) => async ({ name }: { name: string }, method: string) => {
  if (name in lies) { if (lies[name] === "down") throw new Error("down"); return lies[name]; }
  return method === "eth_getTransactionReceipt" ? real.receipt : method === "eth_getBlockByNumber" ? real.block : null;
};

describe("the payment on the landing page", () => {
  it("is opened from what the chain says, with a key that can only listen", async () => {
    const steps: string[] = [], got = await hearIt((step) => steps.push(step), { ask: ask() });
    expect(got).toMatchObject({ amount: 5n * 10n ** 16n, word: "ukulele", log: { transactionHash: PAID } });
    expect(new Date(got.at).toISOString()).toMatch(/^2026-12-25T21:3/);
    expect(got.payer).toMatch(/^0xa036/i);
    expect(got.by.length).toBeGreaterThanOrEqual(2);
    expect(got.locked.startsWith(lockedText(1500))).toBe(true);
    expect(steps).toEqual(["reading", "opening", "asking"]);
  });
  it("isn't shown when only one operator answers", async () => {
    await expect(hearIt(undefined, { ask: ask({ "BNB Chain": "down", thirdweb: "down", Sentio: "down" }), patienceMs: 0 })).rejects.toThrow();
  });
  it("is asked for again when nobody answers the first time, as on a slow connection", async () => {
    let asked = 0;
    const slow = async (one: { name: string }, method: string) => { if (++asked <= 4) throw new Error("timed out"); return ask()(one, method); };
    expect((await hearIt(undefined, { ask: slow })).word).toBe("ukulele");
  });
  it("gives up after that, rather than wait for ever", async () => {
    let asked = 0;
    await expect(hearIt(undefined, { ask: async () => { asked += 1; throw new Error("timed out"); } })).rejects.toThrow();
    expect(asked).toBe(8);
  });
  it("is refused as a copy from another contract", async () => {
    const got: Payment = await hearIt(undefined, { ask: ask() });
    expect((await forge(got, { ask: ask() })).why).toMatch(/different contract/);
  });
  it("is refused for any other sale, even one for the same amount", async () => {
    const got = await hearIt(undefined, { ask: ask() });
    expect((await repeat(got, got.amount)).why).toMatch(/another sale/);
  });
  it("says how old it is in plain words", () => expect([since(20_000), since(3_600_000), since(5 * 86_400_000)]).toEqual(["1 minute", "1 hour", "5 days"]));
});

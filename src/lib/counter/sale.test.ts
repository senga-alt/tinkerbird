import { describe, expect, it } from "vitest";
import { matchSale, saleSeed, settle, TAG_BYTES, type Payment, type Sale } from "./sale";

const DOLLAR = 10n ** 18n;
const COUNTER = "counter-one-address";
let n = 0;
const sale = (over: Partial<Sale> = {}): Sale => ({ id: `s${++n}`, nonce: crypto.getRandomValues(new Uint8Array(16)), word: "Mango", due: 2n * DOLLAR, openedAt: 0, expiresAt: 1000, closed: false, paidAt: null, ...over });
const paid = (amount: bigint, s: Sale | null, over: Partial<Payment> = {}): Payment => ({ tag: `0x${++n}`, tx: "0x0", amount, saleId: s?.id ?? null, at: 500, landed: 500, ...over });

describe("matching a payment to its sale", () => {
  it("finds the right one of two sales for the same amount", async () => {
    const [a, b] = [sale(), sale()];
    expect(await matchSale(await saleSeed(b, COUNTER), [a, b], COUNTER)).toBe(b);
  });
  it("doesn't take an old payment for a new sale of the same amount", async () => {
    expect(await matchSale(await saleSeed(sale(), COUNTER), [sale()], COUNTER)).toBeNull();
  });
  it("is tied to the counter and the amount", async () => {
    const s = sale(), seed = await saleSeed(s, COUNTER);
    expect(await matchSale(seed, [s], "counter-two-address")).toBeNull();
    expect(await matchSale(seed, [{ ...s, due: 3n * DOLLAR }], COUNTER)).toBeNull();
  });
  it("keeps half the seed random, so the coin's contents stay hidden", async () => {
    const s = sale(), [a, b] = [await saleSeed(s, COUNTER), await saleSeed(s, COUNTER)];
    expect(a.slice(0, TAG_BYTES)).toEqual(b.slice(0, TAG_BYTES));
    expect(a.slice(TAG_BYTES)).not.toEqual(b.slice(TAG_BYTES));
  });
});

describe("what a payment means", () => {
  it("is heard when it covers the price", () => {
    const s = sale();
    expect(settle(paid(2n * DOLLAR, s), s, [])).toMatchObject({ kind: "heard", extra: 0n, payments: 1 });
  });
  it("is short when one unit is missing", () => {
    const s = sale();
    expect(settle(paid(2n * DOLLAR - 1n, s), s, [])).toMatchObject({ kind: "short", missing: 1n });
  });
  it("is heard once two payments add up", () => {
    const s = sale(), first = paid(DOLLAR, s);
    expect(settle(paid(DOLLAR, s), s, [first])).toMatchObject({ kind: "heard", arrived: DOLLAR, total: 2n * DOLLAR, payments: 2 });
  });
  it("reports what was paid beyond the price", () => {
    const s = sale();
    expect(settle(paid(3n * DOLLAR, s), s, [])).toMatchObject({ kind: "heard", extra: DOLLAR });
  });
  it("doesn't pay a sale twice", () => {
    const s = sale({ paidAt: 400 }), first = paid(2n * DOLLAR, s);
    expect(settle(paid(2n * DOLLAR, s), s, [first]).kind).toBe("again");
  });
  it("doesn't call a closed sale paid because of an earlier late payment", () => {
    const s = sale({ closed: true }), first = paid(2n * DOLLAR, s);
    expect(settle(paid(2n * DOLLAR, s), s, [first]).kind).toBe("late");
  });
  it("doesn't count the same coin twice", () => {
    const s = sale(), one = paid(DOLLAR, s);
    expect(settle(one, s, [one]).kind).toBe("short");
  });
  it.each([["closed", { closed: true }], ["timed out", { expiresAt: 100 }]])("is late when the sale was %s", (_n, over) => {
    const s = sale(over);
    expect(settle(paid(2n * DOLLAR, s), s, []).kind).toBe("late");
  });
  it("isn't late when it landed in time and was only heard later", () => {
    const s = sale({ expiresAt: 600 });
    expect(settle(paid(2n * DOLLAR, s, { at: 9000 }), s, []).kind).toBe("heard");
  });
  it("never pays a sale by amount alone", () => {
    expect(settle(paid(2n * DOLLAR, null), null, []).kind).toBe("loose");
  });
  it("ignores payments for other sales", () => {
    const [a, b] = [sale(), sale()];
    expect(settle(paid(DOLLAR, a), a, [paid(DOLLAR, b)]).kind).toBe("short");
  });
});

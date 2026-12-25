import "fake-indexeddb/auto";
import type { Hex } from "viem";
import { beforeEach, describe, expect, it } from "vitest";
import { openBook, type Book } from "./book";
import { saleSeed, type Sale } from "./sale";

const DOLLAR = 10n ** 18n;
const COUNTER = "counter-one-address";
let n = 0, name = "", book: Book;
beforeEach(async () => { book = await openBook((name = `book-${++n}`), COUNTER); });

const begin = async (over: Partial<Sale> = {}) => {
  const sale: Sale = { id: `s${++n}`, nonce: crypto.getRandomValues(new Uint8Array(16)), word: "mango", due: 2n * DOLLAR, openedAt: 0, expiresAt: 1000, closed: false, paidAt: null, ...over };
  await book.startSale(sale);
  return sale;
};
const coin = async (amount: bigint, sale?: Sale) => ({
  tag: `0x${(++n).toString(16)}` as Hex, tx: "0xaa" as Hex, amount,
  seed: sale ? await saleSeed(sale, COUNTER) : crypto.getRandomValues(new Uint8Array(32)),
});

describe("a payment counts once", () => {
  it("is announced once when two copies finish at the same moment", async () => {
    const one = await coin(2n * DOLLAR, await begin());
    const results = await Promise.all([book.record(one, 500), book.record({ ...one, tx: "0xbb" }, 500)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await book.payments()).toHaveLength(1);
  });

  it("is still known after a reload", async () => {
    const one = await coin(2n * DOLLAR, await begin());
    await book.record(one, 500);
    book.close();
    const again = await openBook(name, COUNTER);
    expect(await again.known()).toEqual([one.tag]);
    expect(await again.record(one, 600)).toBeNull();
  });
});

describe("sales", () => {
  it("marks only the sale the payment was made for", async () => {
    const [a, b] = [await begin(), await begin()];
    expect(await book.record(await coin(2n * DOLLAR, b), 500)).toMatchObject({ kind: "heard", sale: { id: b.id, paidAt: 500 } });
    const saved = await book.sales();
    expect(saved.find((s) => s.id === a.id)!.paidAt).toBeNull();
    expect(saved.find((s) => s.id === b.id)!.paidAt).toBe(500);
  });

  it("adds up two part payments that arrive together", async () => {
    const sale = await begin();
    const [x, y] = [await coin(DOLLAR, sale), await coin(DOLLAR, sale)];
    const kinds = (await Promise.all([book.record(x, 500), book.record(y, 500)])).map((o) => o?.kind);
    expect(kinds.sort()).toEqual(["heard", "short"]);
  });

  it("calls a second full payment extra, even after staff press Done", async () => {
    const sale = await begin();
    await book.record(await coin(2n * DOLLAR, sale), 500);
    await book.closeSale(sale.id);
    expect((await book.record(await coin(2n * DOLLAR, sale), 600))?.kind).toBe("again");
  });

  it("counts late money once the sale is opened again", async () => {
    const sale = await begin();
    await book.closeSale(sale.id);
    expect((await book.record(await coin(2n * DOLLAR, sale), 500))?.kind).toBe("late");
    expect((await book.sales())[0].paidAt).toBeNull();
    const [{ tag }] = await book.notices();
    expect(await book.acceptLate(tag, 700, 2000)).toMatchObject({ kind: "heard", sale: { closed: false, paidAt: 700 } });
    expect(await book.acceptLate(tag, 800, 2000)).toBeNull();
  });

  it("doesn't call a reopened sale paid when the late money was too little", async () => {
    const sale = await begin();
    await book.closeSale(sale.id);
    await book.record(await coin(DOLLAR, sale), 500);
    expect(await book.acceptLate((await book.notices())[0].tag, 700, 2000)).toMatchObject({ kind: "short", sale: { paidAt: null } });
    expect((await book.record(await coin(DOLLAR, sale), 800))?.kind).toBe("heard");
  });
});

describe("what staff haven't cleared", () => {
  it("is still there after a reload, newest first, until they clear it", async () => {
    const first = await coin(DOLLAR), second = await coin(3n * DOLLAR);
    await book.record(first, 500);
    await book.record(second, 500, { live: false, age: 100 });
    book.close();
    const again = await openBook(name, COUNTER);
    expect((await again.notices()).map((x) => x.tag)).toEqual([second.tag, first.tag]);
    expect((await again.notices())[0]).toMatchObject({ live: false, landed: 400 });
    await again.clear(second.tag);
    expect((await again.notices()).map((x) => x.tag)).toEqual([first.tag]);
  });

  it("counts two late payments for one sale once, whichever is accepted", async () => {
    const sale = await begin();
    await book.closeSale(sale.id);
    await book.record(await coin(2n * DOLLAR, sale), 500);
    await book.record(await coin(2n * DOLLAR, sale), 600);
    expect(await book.acceptLate((await book.notices())[0].tag, 700, 2000)).toMatchObject({ kind: "heard", total: 4n * DOLLAR, extra: 2n * DOLLAR });
    expect(await book.notices()).toHaveLength(1);
  });

  it("writes tiny stray payments down without interrupting anybody", async () => {
    await book.record(await coin(1n), 500);
    expect(await book.payments()).toHaveLength(1);
    expect(await book.notices()).toHaveLength(0);
  });
});

describe("a payment with no sale word", () => {
  it("can't be tied to a sale that started after it landed", async () => {
    const sale = await begin({ openedAt: 450 }), old = await coin(2n * DOLLAR);
    await book.record(old, 500, { age: 100 });
    expect(await book.matchByHand(old.tag, sale.id, 600)).toBeNull();
  });

  it("is never tied to a sale by its amount, only by hand, and only once", async () => {
    const [a, b] = [await begin(), await begin()];
    const loose = await coin(2n * DOLLAR);
    expect((await book.record(loose, 500))?.kind).toBe("loose");
    expect((await book.sales()).every((s) => s.paidAt === null)).toBe(true);
    expect((await book.matchByHand(loose.tag, a.id, 600))?.kind).toBe("heard");
    expect(await book.matchByHand(loose.tag, b.id, 700)).toBeNull();
    expect((await book.sales()).filter((s) => s.paidAt !== null).map((s) => s.id)).toEqual([a.id]);
  });
});

it("remembers how far it has checked", async () => {
  expect(await book.mark()).toBeUndefined();
  await book.setMark(112_233_445n);
  expect(await book.mark()).toBe(112_233_445n);
});

import { describe, expect, it } from "vitest";
import { prepare } from "../counter/coin";
import { decodePairing } from "../shop/keys";
import list from "../../../public/payments.json";
import real from "./paid.json";
import { inTheOpen, partsOf, repeats, traces, type Public } from "./stranger";

await prepare();
const payment = { input: real.transaction.input, logs: real.receipt.logs } as unknown as Public;
const shop = decodePairing(list.counters[2].code).key.address;
/** Slips something into the transaction, where it starts in the middle of a word. */
const with_ = (hex: string): Public => ({ ...payment, input: `${payment.input}0000ab${hex}cd` });

describe("somebody without a key", () => {
  it("can't read which shop was paid, even with the shop's own address in hand", () => expect(traces(payment, shop)).toEqual([]));

  // A search that finds nothing proves nothing unless it would have found the shop.
  it("would find any part of that address, whole, without its sign byte, or back to front", () => {
    const parts = Object.entries(partsOf(shop));
    expect(parts.map(([name]) => name)).toEqual(["spending key", "nullifier key", "encryption key", "discovery key", "owner's mark"]);
    for (const [name, hex] of parts) {
      const short = hex.slice(-64), back = short.match(/../g)!.reverse().join("");
      for (const form of [hex, short, back, hex.toUpperCase()]) expect(traces(with_(form), shop)).toEqual([name]);
    }
  });

  it("would find it in an event as well", () => {
    const [name, hex] = Object.entries(partsOf(shop))[2];
    expect(traces({ ...payment, logs: [...payment.logs, { ...payment.logs[0], data: `0x${hex}` }] }, shop)).toEqual([name]);
  });

  // A hash of the address, or a hidden tag, is no part of the address. It would still be the same every time.
  it("would notice anything that is in every payment to one shop and in no other", () => {
    const noise = () => crypto.getRandomValues(new Uint8Array(40)).reduce((hex, byte) => hex + byte.toString(16).padStart(2, "0"), "");
    const some = (tag = "") => Array.from({ length: 5 }, () => with_(noise() + tag + noise()));
    expect(repeats(some(), some())).toBe(0);
    expect(repeats(some("c0ffee00c0ffee11"), some())).toBeGreaterThan(0);
    expect(repeats(some("c0ffee00c0ffee11"), some("c0ffee00c0ffee11"))).toBe(0);
  });

  it("can read who paid and how much, when an ordinary wallet pays", () => {
    expect(inTheOpen(payment)).toEqual({ payer: expect.stringMatching(/^0xa036/i), amount: 5n * 10n ** 16n });
  });

  it("can read neither when no USDT moves in the open", () => {
    expect(inTheOpen({ ...payment, logs: payment.logs.filter((log) => !/^0x55d3/i.test(log.address)) })).toBeNull();
  });
});

describe("the published test payments", () => {
  it("are 26 different transactions, each to a counter whose code opens", () => {
    expect(new Set(list.payments.map(({ tx }) => tx)).size).toBe(26);
    for (const { tx } of list.payments) expect(tx).toMatch(/^0x[0-9a-f]{64}$/);
    for (const { code } of list.counters) expect(() => decodePairing(code)).not.toThrow();
    expect(list.counters.map(({ name }) => list.payments.filter(({ counter }) => counter === name).length)).toEqual([13, 12, 1]);
  });
});

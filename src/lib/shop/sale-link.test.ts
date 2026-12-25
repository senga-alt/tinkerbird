import { beforeAll, describe, expect, it } from "vitest";
import { prepare } from "../counter/coin";
import { listeningKey, newSeed, payAddress } from "./keys";
import { decodeOffer, encodeOffer, type SaleOffer } from "./sale-link";

const DOLLAR = 10n ** 18n;
let offer: SaleOffer;
beforeAll(async () => {
  await prepare();
  offer = { nonce: crypto.getRandomValues(new Uint8Array(16)), due: 5n * DOLLAR, left: 5n * DOLLAR, expiresAt: 1_800_000_000_000, word: "lemon", address: payAddress(listeningKey(newSeed(), 1)), counter: "Café till" };
});

describe("a sale's code", () => {
  it("comes back exactly as it was", () => {
    expect(decodeOffer(encodeOffer(offer))).toEqual(offer);
    expect(decodeOffer(encodeOffer({ ...offer, left: 2n * DOLLAR }))).toEqual({ ...offer, left: 2n * DOLLAR });
  });
  it("keeps to characters a link carries unchanged", () => expect(encodeOffer(offer)).toMatch(/^[\w.-]+$/));
  it("is refused if any part is wrong", () => {
    const parts = encodeOffer(offer).split(".");
    const swap = (i: number, value: string) => parts.map((p, n) => (n === i ? value : p)).join(".");
    const address = parts[6];
    const bad = ["", "1", swap(0, "2"), swap(1, "AAAA"), swap(2, "0"), swap(2, "zzzzzzzzzzzzzzzzzzzz"), swap(3, "zzzzzzzzzzzzzz"), swap(5, "mango"), swap(6, address.slice(0, -1) + (address.endsWith("A") ? "B" : "A")), swap(7, "!!"), `${encodeOffer(offer)}.x`];
    for (const code of bad) expect(decodeOffer(code), code.slice(0, 40)).toBeNull();
  });
  it("won't pass on a name that hides text", () => expect(decodeOffer(encodeOffer({ ...offer, counter: "Till\u202Eevil" }))).toBeNull());
});

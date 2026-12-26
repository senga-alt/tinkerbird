import { describe, expect, it } from "vitest";
import type { SaleOffer } from "../shop/sale-link";
import { viewOf, type Page } from "./view";

const NOW = 1_790_000_000_000;
const page: Page = { offer: undefined, payment: { at: "open" }, fee: 0n, wallets: [], apps: [], phone: true, choosing: false, copied: false, online: true, failed: false };
const offer = { counter: "Front counter", word: "lemon", left: 5n * 10n ** 17n, expiresAt: NOW + 600_000 } as SaleOffer;

describe("the payment page", () => {
  // Some wallets drop the end of a link. Its customer has to scan again, and somebody who opened /pay alone needs a way on.
  it("asks for the code again when the sale is missing, and offers to say what this is", () => {
    const { headline, buttons } = viewOf({ ...page, offer: null }, NOW);
    expect(headline).toBe("Scan the code again.");
    expect(buttons).toEqual([{ label: "What is Tinkerbird?", action: { do: "go", to: "/" } }]);
  });

  it("never offers to pay for a sale it doesn't have", () => {
    for (const nothing of [null, undefined]) expect(viewOf({ ...page, offer: nothing }, NOW).buttons.filter(({ action }) => ["pay", "use", "choose"].includes(action.do))).toEqual([]);
  });

  it("says who, what and how much before anybody pays", () => {
    expect(viewOf({ ...page, offer, wallets: [{ id: "a", name: "A wallet" }] }, NOW)).toMatchObject({ amount: "0.50", word: "Lemon", status: "Open 10 min", buttons: [{ label: "Pay 0.50 USDT", action: { do: "pay" }, main: true }] });
  });
});

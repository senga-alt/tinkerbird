import { describe, expect, it } from "vitest";
import { money, MOST, owed, press, tooMuch, typed } from "./money";

const DOLLAR = 10n ** 18n;
const keys = (...pressed: string[]) => pressed.reduce(press, "");

describe("money on the screen", () => {
  it("never shows more than arrived", () => {
    expect(money(2n * DOLLAR)).toBe("2.00");
    expect(money(1250n * DOLLAR)).toBe("1,250.00");
    expect(money(2n * DOLLAR - 1n)).toBe("1.999999");
    expect(money(DOLLAR / 2n)).toBe("0.50");
    expect(money(1n)).toBe("0.00");
  });
  it("never says nothing is owed while something is", () => {
    expect(owed(3n * DOLLAR)).toBe("3.00");
    expect(owed(1n)).toBe("0.000001");
    expect(owed(0n)).toBe("0.00");
  });
});

describe("typing an amount", () => {
  it("reads what the keypad can make", () => {
    expect(typed(keys("2", ".", "5"))).toBe((25n * DOLLAR) / 10n);
    expect(typed(keys(".", "0", "5"))).toBe(DOLLAR / 20n);
    expect(typed(keys("0", "0", "7"))).toBe(7n * DOLLAR);
    expect(typed("9999.99")).toBe(MOST);
  });
  it("ignores keys that would make nonsense", () => {
    expect(keys("1", ".", ".", "2", "3", "4")).toBe("1.23");
    expect(keys("1", "2", "back", "back", "back")).toBe("");
  });
  it("keeps every digit of an amount that is too big, and won't sell for it", () => {
    const text = keys("1", "2", "5", "0", "0");
    expect(text).toBe("12500");
    expect(typed(text)).toBeNull();
    expect(tooMuch(text)).toBe(true);
    expect([tooMuch("9999.99"), tooMuch("0"), tooMuch("")]).toEqual([false, false, false]);
  });
  it("won't start a sale for nothing", () => {
    for (const text of ["", "0", "0.", "0.00", "abc", "-1", "1e3"]) expect(typed(text), text).toBeNull();
  });
});

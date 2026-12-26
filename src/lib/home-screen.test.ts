import { describe, expect, it } from "vitest";
import type { Snapshot } from "./counter/session";
import { viewOf } from "./counter/view";
import { cantStayOn, isApple } from "./home-screen";
import { viewOf as ownerView, type Page } from "./owner/view";

const NOW = 1_790_000_000_000;
const counter: Snapshot = { counter: "Front counter", ears: { feeds: ["one"], caughtUp: true }, pulse: true, paused: false, place: "here", offline: false, triedAt: null, deafSince: null, heardOnce: true, missed: null, sound: "on", sales: [], payments: [], saleId: null, recalled: true, checking: [], notices: [], broken: null };
const idle = { typing: null, asking: false };
const shop: Page = { shop: { counters: [{ number: 1, name: "Front counter", cut: null } as never], safe: false }, place: { at: "home" }, till: { takings: [], progress: 1, upTo: NOW, lost: false, gap: false }, cash: { at: "idle" }, typed: "", wrong: null, words: null, wallets: [], failed: false, busy: false };
const labels = (view: { buttons: { label: string }[] }) => view.buttons.map((button) => button.label);

describe("the home screen", () => {
  it("knows an iPhone and an iPad, which calls itself a Mac", () => {
    expect(isApple({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)", maxTouchPoints: 5 })).toBe(true);
    expect(isApple({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 })).toBe(true);
    expect(isApple({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 })).toBe(false);
    expect(isApple({ userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9)", maxTouchPoints: 5 })).toBe(false);
  });

  it("is offered on a new counter, and never once the counter has work", () => {
    expect(labels(viewOf(counter, { ...idle, offer: "ask" }, NOW))).toEqual(["Home screen", "New sale"]);
    expect(labels(viewOf(counter, idle, NOW))).toEqual(["New sale"]);
    const sale = { id: "a", nonce: new Uint8Array(16), word: "lemon" as const, due: 1n, openedAt: NOW, expiresAt: NOW + 9, closed: false, paidAt: null };
    expect(labels(viewOf({ ...counter, sales: [sale] }, { ...idle, offer: "ask" }, NOW))).toEqual(["New sale"]);
  });

  it("never covers a counter that can't hear", () => {
    expect(viewOf(counter, { ...idle, showing: true }, NOW).state).toBe("home");
    expect(viewOf({ ...counter, deafSince: NOW - 1000 }, { ...idle, showing: true }, NOW).state).toBe("deaf");
  });

  it("sends an iPhone's owner to their 12 words first", () => {
    expect(labels(ownerView({ ...shop, place: { at: "home-screen" } }, NOW))).toEqual(["Back", "See the words"]);
    expect(labels(ownerView({ ...shop, shop: { ...shop.shop!, safe: true }, place: { at: "home-screen" } }, NOW))).toEqual(["Done"]);
    expect(ownerView({ ...shop, offer: "ask" }, NOW).rows.some((row) => row.id === "home-screen")).toBe(true);
    expect(ownerView(shop, NOW).rows.some((row) => row.id === "home-screen")).toBe(false);
  });
});

describe("a home screen app that can't keep its screen on", () => {
  const on = (version: string, app = true) => cantStayOn({ userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X)` }, app);
  it("is one from before iOS 18.4, and never a page in Safari", () => {
    expect([on("17_6"), on("18_3"), on("18_3_2")]).toEqual([true, true, true]);
    expect([on("18_4"), on("18_7"), on("26_1"), on("17_6", false)]).toEqual([false, false, false, false]);
    expect(cantStayOn({ userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9)" }, true)).toBe(false);
  });
});

describe("opened with no internet", () => {
  it("says so at once, instead of getting ready for 20 seconds", () => {
    const fresh = { ...counter, heardOnce: false, deafSince: NOW - 500 };
    expect(viewOf(fresh, idle, NOW).state).toBe("connecting");
    const view = viewOf({ ...fresh, offline: true }, idle, NOW);
    expect(view.state).toBe("deaf");
    expect(view.message).toContain("no internet");
  });
});

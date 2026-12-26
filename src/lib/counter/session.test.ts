import "fake-indexeddb/auto";
import type { Hex } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openBook, type Book } from "./book";
import type { Coin, ListeningKey } from "./coin";
import type { ListenerEvents } from "./listener";
import type { Place } from "./pulse";
import { saleSeed, type Sale } from "./sale";
import { createSession, SALE_MS, type Session } from "./session";
import { FRESH_MS, viewOf, type Local } from "./view";

const DOLLAR = 10n ** 18n, ADDRESS = "counter-address";
let n = 0, clock = 0, book: Book, session: Session, events: ListenerEvents, said: string[], sounds: string[], prepared: string[], place: Place, spoken: "clips" | "failed", hears: number;

const open = () => {
  session = createSession({
    name: "Front counter", key: {} as ListeningKey, address: ADDRESS, book, now: () => clock,
    voice: { unlock: async () => true, preload: async () => true, ready: async (clips) => { prepared.push(clips.join(" ")); }, say: async (clips, text = "") => { said.push(text); sounds.push(clips[0]); return spoken; } },
    hear: (_, on) => { hears++; events = on; return () => {}; },
    beat: async () => true, where: async () => place,
  });
  return session.start();
};
const listening = () => { events.onEars!({ feeds: ["one"], caughtUp: true }); return vi.waitFor(() => expect(session.getSnapshot().deafSince).toBeNull()); };
beforeEach(async () => {
  clock = 1_800_000_000_000; said = []; sounds = []; prepared = []; place = "here"; spoken = "clips"; hears = 0;
  book = await openBook(`session-${++n}`, ADDRESS);
  await open();
  await listening();
  await session.turnSoundOn();
  said = []; sounds = [];
});

const view = (local: Partial<Local> = {}) => viewOf(session.getSnapshot(), { typing: null, asking: false, ...local }, clock);
const sell = async (due = 2n * DOLLAR): Promise<Sale> => { await session.startSale(due); return session.getSnapshot().sales.find((s) => s.id === session.getSnapshot().saleId)!; };
const coin = async (amount: bigint, sale?: Sale) => ({ tag: `0x${(++n).toString(16)}` as Hex, tx: "0xaa" as Hex, amount, seed: sale ? await saleSeed(sale, ADDRESS) : new Uint8Array(32).fill(9), problems: [] }) as unknown as Coin;
const land = async (amount: bigint, sale?: Sale, live = true) => { const c = await coin(amount, sale); await events.onHeard({ coin: c, block: 1n, confirmation: { confirmed: true, by: [] }, live, age: 0 }); return c; };

describe("a sale from start to finish", () => {
  it("waits, checks, turns green only when paid, and goes back to ready", async () => {
    const sale = await sell();
    expect(view()).toMatchObject({ state: "waiting", ground: "listening", amount: "2.00", stage: "code" });
    const c = await coin(2n * DOLLAR, sale);
    events.onSeen!(c);
    await vi.waitFor(() => expect(view()).toMatchObject({ state: "checking", ground: "checking", stage: "near" }));
    expect(said).toEqual([]);
    await events.onHeard({ coin: c, block: 1n, confirmation: { confirmed: true, by: [] }, live: true, age: 0 });
    expect(view()).toMatchObject({ state: "heard", ground: "paid", stage: "object", amount: "2.00" });
    expect(said).toHaveLength(1);
    session.clear(c.tag);
    expect(view().state).toBe("ready");
  });

  it("doesn't say what is open after a reload until the open sale is back on screen", async () => {
    const sale = await sell(), again = open();
    expect(session.getSnapshot().recalled).toBe(false);
    const seen: (string | null)[] = [];
    session.subscribe(() => { const s = session.getSnapshot(); if (s.recalled) seen.push(s.saleId); });
    await again;
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([sale.id]));
  });

  it("has the words ready before the money lands", async () => {
    const sale = await sell();
    expect(prepared).toEqual([`call 2-dollars ${sale.word}`]);
    events.onSeen!(await coin(3n * DOLLAR, sale));
    await vi.waitFor(() => expect(prepared[1]).toBe(`call 3-dollars ${sale.word}`));
  });

  it("stops being green by itself, so an old payment can't pass for a new one", async () => {
    await land(2n * DOLLAR, await sell());
    clock += FRESH_MS - 1;
    expect(view().ground).toBe("paid");
    clock += 1;
    expect(view()).toMatchObject({ state: "earlier", ground: "listening", detail: "Not a new payment." });
  });

  it("asks for the rest when part is paid", async () => {
    const sale = await sell(5n * DOLLAR), c = await land(2n * DOLLAR, sale);
    expect(view()).toMatchObject({ state: "short", ground: "stop", status: "Not paid", headline: "Not paid yet.", amount: "3.00", detail: "2.00 of 5.00 USDT has landed." });
    session.clear(c.tag);
    expect(view()).toMatchObject({ state: "waiting", amount: "3.00", message: "3.00 still to pay.", detail: "2.00 of 5.00 USDT has landed." });
    await land(3n * DOLLAR, sale);
    expect(view()).toMatchObject({ state: "heard", amount: "5.00" });
  });

  it("says when a sale is paid twice", async () => {
    const sale = await sell();
    await land(2n * DOLLAR, sale);
    await land(2n * DOLLAR, sale);
    expect(view()).toMatchObject({ state: "extra", ground: "stop", more: 1 });
  });
});

describe("money that doesn't fit", () => {
  it("is late after the sale was cancelled, until staff accept it", async () => {
    const sale = await sell();
    await session.cancelSale(sale.id);
    const c = await land(2n * DOLLAR, sale);
    expect(view()).toMatchObject({ state: "late", ground: "stop" });
    await session.acceptLate(c.tag);
    expect(view()).toMatchObject({ state: "heard", word: sale.word[0].toUpperCase() + sale.word.slice(1) });
  });

  it("is late after the sale ran out of time", async () => {
    const sale = await sell();
    clock += SALE_MS + 1;
    expect(view().state).toBe("timed-out");
    await land(2n * DOLLAR, sale);
    expect(view().state).toBe("late");
  });

  it("has no word until staff say which sale it was for", async () => {
    const sale = await sell(), c = await land(2n * DOLLAR);
    expect(view()).toMatchObject({ state: "loose", word: null });
    await session.matchByHand(c.tag, sale.id);
    // Staff said so, not the chain, so it never turns the screen green.
    expect(view()).toMatchObject({ state: "matched", ground: "listening" });
  });
});

describe("what the counter admits to", () => {
  it("says it can't hear, even over an earlier payment, but never hides a new one", async () => {
    await land(2n * DOLLAR, await sell());
    session.offline();
    expect(view().state).toBe("heard");
    clock += FRESH_MS;
    expect(view()).toMatchObject({ state: "deaf", ground: "deaf" });
    await listening();
    expect(view().state).toBe("earlier");
  });

  it("says when payments may have been missed", async () => {
    events.onMissed!(1n, 10_001n);
    expect(view()).toMatchObject({ state: "missed", ground: "stop" });
    session.clearMissed();
    expect(view().state).toBe("ready");
  });

  it("says its sound is off as soon as speaking fails", async () => {
    const sale = await sell();
    spoken = "failed";
    await land(2n * DOLLAR, sale);
    await vi.waitFor(() => expect(session.getSnapshot().sound).toBe("off"));
    expect(view()).toMatchObject({ state: "heard", mute: true });
  });

  it("never announces a payment it couldn't save, and lets the listener try again", async () => {
    const sale = await sell();
    vi.spyOn(book, "record").mockRejectedValueOnce(new Error("full"));
    await expect(land(2n * DOLLAR, sale)).rejects.toThrow();
    expect(said).toEqual([]);
    expect(view()).toMatchObject({ state: "broken", ground: "deaf" });
    await land(2n * DOLLAR, sale);
    expect(view().state).toBe("heard");
  });

  it("doesn't show a code for a sale it couldn't save", async () => {
    vi.spyOn(book, "startSale").mockRejectedValueOnce(new Error("full"));
    await session.startSale(DOLLAR);
    expect(view().state).toBe("broken");
  });
});

describe("a phone's day", () => {
  it("shows old money without calling it out", async () => {
    await land(2n * DOLLAR, undefined, false);
    expect(view().state).toBe("loose");
    expect(said).toEqual([]);
  });

  it("listens again after a sleep, but not after a glance away", async () => {
    session.sleep(); clock += 2000; session.wake();
    expect(hears).toBe(1);
    session.sleep(); clock += 60_000; session.wake();
    await vi.waitFor(() => expect(hears).toBe(2));
    expect(session.getSnapshot().deafSince).not.toBeNull();
  });

  it("picks up the open sale after a reload", async () => {
    const sale = await sell();
    session.stop();
    await open();
    await listening();
    expect(view()).toMatchObject({ state: "waiting", saleId: sale.id, mute: true });
  });

  it("keeps a sale waiting while the next customer is served", async () => {
    const first = await sell();
    session.showSale(null);
    const second = await sell(3n * DOLLAR);
    await land(2n * DOLLAR, first);
    expect(view()).toMatchObject({ state: "heard", saleId: first.id });
    session.clear(session.getSnapshot().notices[0].tag);
    expect(view()).toMatchObject({ state: "waiting", saleId: second.id });
  });
});

describe("the same counter on two phones", () => {
  /** A sale opened on the other phone: same key, same address, unknown here. */
  const elsewhere = (): Sale => ({ id: "x", nonce: crypto.getRandomValues(new Uint8Array(16)), word: "duck", due: 2n * DOLLAR, openedAt: clock, expiresAt: clock + SALE_MS, closed: false, paidAt: null });

  it("says a payment belongs to a sale another phone opened, and never turns green for it", async () => {
    const mine = await sell(), c = await land(2n * DOLLAR, elsewhere());
    expect(view()).toMatchObject({ state: "foreign", ground: "stop", word: "Duck", rows: [], headline: "Not this phone’s sale." });
    expect(said).toEqual(["Not for this phone."]);
    // The other phone already counted this money, so it must not pay for a sale here as well.
    await session.matchByHand(c.tag, mine.id);
    expect(session.getSnapshot().sales.find((s) => s.id === mine.id)?.paidAt).toBeNull();
    session.clear(c.tag);
    expect(view()).toMatchObject({ state: "waiting", saleId: mine.id });
  });

  it("still knows it after a reload, and names it in the list", async () => {
    await land(2n * DOLLAR, elsewhere());
    session.stop(); await open(); await listening();
    expect(view().state).toBe("foreign");
    session.clear(session.getSnapshot().notices[0].tag);
    session.screenOnly();
    expect(view().rows[0]).toMatchObject({ label: "Duck", word: null });
    expect(view().rows[0].note).toContain("another phone’s sale");
  });

  it("isn't set off by a prankster's dust", async () => {
    await land(1n, elsewhere());
    expect(view().state).toBe("ready");
  });
});

describe("what is safe to hand over for", () => {
  it("plays the paid sound only for a sale that is paid in full", async () => {
    const sale = await sell(5n * DOLLAR);
    await land(2n * DOLLAR, sale);
    await land(3n * DOLLAR, sale);
    await land(5n * DOLLAR, sale);
    await land(5n * DOLLAR);
    expect(sounds).toEqual(["wait", "call", "wait", "wait"]);
  });

  it("warns that the screen may turn off, but not over a sale", async () => {
    expect(view({ drowsy: "iphone" })).toMatchObject({ state: "drowsy", ground: "stop" });
    await sell();
    expect(view({ drowsy: "iphone" }).state).toBe("waiting");
  });
});

describe("when AnomaPay moves", () => {
  /** Runs the pulses by hand, so an hour takes no time. */
  const pulses = async (n: number) => { for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(4000); };
  const restart = async () => { session.stop(); await open(); events.onEars!({ feeds: ["one"], caughtUp: true }); };

  it("says so after two answers, and listens again when it is back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      place = "moved";
      await restart();
      await pulses(2);
      expect(view()).toMatchObject({ state: "deaf", ground: "deaf", headline: "AnomaPay has moved." });
      place = "off";
      await pulses(20);
      expect(view()).toMatchObject({ state: "deaf", headline: "AnomaPay is switched off." });
      place = "here";
      await pulses(20);
      expect(view().state).not.toBe("deaf");
    } finally { vi.useRealTimers(); }
  });

  it("ignores one odd answer, and notices a move within about an hour", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let asked = 0;
      session.stop();
      session = createSession({
        name: "x", key: {} as ListeningKey, address: ADDRESS, book, now: () => clock, beat: async () => true,
        where: async () => (++asked === 2 ? "here" : "moved"),
        voice: { unlock: async () => true, preload: async () => true, ready: async () => {}, say: async () => "clips" },
        hear: (_, on) => { events = on; return () => {}; },
      });
      await session.start();
      events.onEars!({ feeds: ["one"], caughtUp: true });
      await pulses(10);
      expect(session.getSnapshot()).toMatchObject({ place: "here", deafSince: null });
      expect(asked).toBe(2);
      await pulses(905);
      expect(session.getSnapshot().place).toBe("moved");
    } finally { vi.useRealTimers(); }
  });
});

describe("what attacks on the counter found", () => {
  it("offers every open sale for a payment with no word, newest first, and none that started after it landed", async () => {
    const first = await sell(); clock += 1000;
    const second = await sell(3n * DOLLAR); clock += 1000;
    const c = await coin(2n * DOLLAR);
    await events.onHeard({ coin: c, block: 1n, confirmation: { confirmed: true, by: [] }, live: true, age: 0 });
    expect(view().rows.map((r) => r.id)).toEqual([second.id, first.id]);
    session.clear(c.tag);
    await events.onHeard({ coin: await coin(2n * DOLLAR), block: 1n, confirmation: { confirmed: true, by: [] }, live: true, age: 1500 });
    expect(view().rows.map((r) => r.id)).toEqual([first.id]);
  });

  it("calls an old payment old, and doesn't announce it", async () => {
    await events.onHeard({ coin: await coin(2n * DOLLAR), block: 1n, confirmation: { confirmed: true, by: [] }, live: false, age: 3_600_000 });
    expect(view()).toMatchObject({ state: "loose", headline: "An old payment.", rows: [] });
    expect(said).toEqual([]);
  });

  it("keeps a payment on screen through a reload until staff clear it", async () => {
    await land(2n * DOLLAR);
    session.stop();
    await open();
    await listening();
    expect(view().state).toBe("loose");
    session.clear(session.getSnapshot().notices[0].tag);
    session.stop();
    await open();
    expect(session.getSnapshot().notices).toEqual([]);
  });

  it("doesn't stay green when the phone's clock is set back", async () => {
    await land(2n * DOLLAR, await sell());
    clock -= 3_600_000;
    expect(view()).toMatchObject({ state: "earlier", ground: "listening" });
  });

  it("says it isn't listening, even while something else is on screen", async () => {
    await land(2n * DOLLAR);
    session.offline();
    expect(view()).toMatchObject({ state: "loose", status: "Not listening" });
  });

  it("shows how much is really arriving", async () => {
    const sale = await sell(5n * DOLLAR);
    events.onSeen!(await coin(DOLLAR / 100n, sale));
    await vi.waitFor(() => expect(view()).toMatchObject({ state: "checking", message: "Only 0.01 is arriving.", detail: "Not paid yet." }));
  });

  it("listens once, however many times the phone wakes and reconnects at the same moment", async () => {
    let running = 0;
    session.stop();
    session = createSession({
      name: "x", key: {} as ListeningKey, address: ADDRESS, book, now: () => clock, beat: async () => true,
      voice: { unlock: async () => true, preload: async () => true, ready: async () => {}, say: async () => "clips" },
      hear: () => { running++; return () => { running--; }; },
    });
    await session.start();
    session.online(); session.online(); session.sleep(); clock += 60_000; session.wake();
    await new Promise((done) => setTimeout(done, 50));
    expect(running).toBe(1);
    session.stop();
    expect(running).toBe(0);
  });

  it("says so when AnomaPay is switched off", async () => {
    session.stop();
    session = createSession({
      name: "x", key: {} as ListeningKey, address: ADDRESS, book, now: () => clock, beat: async () => true, shut: async () => true,
      voice: { unlock: async () => true, preload: async () => true, ready: async () => {}, say: async () => "clips" },
      hear: (_, on) => { events = on; return () => {}; },
    });
    await session.start();
    events.onEars!({ feeds: ["one"], caughtUp: true });
    clock += 30_000;
    await vi.waitFor(() => expect(view()).toMatchObject({ state: "deaf", headline: "AnomaPay is switched off." }));
  });

  it("lists every open sale", async () => {
    for (let i = 0; i < 6; i++) { await sell(); clock += 1; }
    session.showSale(null);
    expect(view()).toMatchObject({ state: "ready", message: "6 sales not paid yet." });
    expect(view().rows).toHaveLength(6);
  });
});

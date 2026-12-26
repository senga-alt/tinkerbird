import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewOf } from "../counter/view";
import { decodeOffer } from "../shop/sale-link";
import { guide } from "./guide";
import { half, practise, type Practice } from "./practice";

vi.mock("../voice/player", () => ({ VoicePlayer: class { level = () => 0; unlock = async () => true; preload = async () => true; ready = async () => {}; say = async () => "spoken"; } }));
const DOLLAR = 10n ** 18n;
let desk: Practice;
const screen = () => viewOf(desk.session.getSnapshot(), { typing: null, asking: false }, Date.now());
const shows = (state: string) => vi.waitFor(() => expect(screen().state).toBe(state), { timeout: 3000, interval: 10 });

beforeEach(async () => { desk = await practise("Practice counter", 60); await shows("sound-off"); await desk.session.turnSoundOn(); await shows("ready"); });
afterEach(() => desk.close());

describe("a practice sale", () => {
  it("goes from waiting to checking to paid, by the counter's own rules", async () => {
    await desk.session.startSale(3n * DOLLAR);
    expect(screen().state).toBe("waiting");
    const paying = desk.pay("full");
    await shows("checking");
    expect(screen().ground).toBe("checking");
    await paying;
    expect(screen()).toMatchObject({ state: "heard", ground: "paid", amount: "3.00" });
  });

  it("isn't paid by half, and is by the rest", async () => {
    await desk.session.startSale(3n * DOLLAR);
    await desk.pay("part");
    expect(screen()).toMatchObject({ state: "short", amount: "1.50" });
    await desk.session.clear(screen().tag!);
    await desk.pay("full");
    expect(screen()).toMatchObject({ state: "heard", amount: "3.00" });
  });

  it("says when it can't hear, and comes back", async () => {
    desk.unplug(true);
    await shows("deaf");
    desk.unplug(false);
    await shows("ready");
  });

  it("starts empty again while an earlier one is still open, as in a second tab", async () => {
    await desk.session.startSale(DOLLAR);
    const other = await practise("Practice counter", 60);
    expect(other.session.getSnapshot().sales).toHaveLength(0);
    other.close();
  });

  it("can never be paid with real money", async () => {
    await desk.session.startSale(DOLLAR);
    const { sales } = desk.session.getSnapshot();
    expect(decodeOffer(desk.session.offer(sales[0]!))).toBeNull();
  });
});

it("halves a price in whole cents", () => {
  expect([3n * DOLLAR, 5n * DOLLAR / 100n, DOLLAR / 100n].map(half)).toEqual([15n * DOLLAR / 10n, 2n * DOLLAR / 100n, DOLLAR / 1000n]);
});

describe("the guide", () => {
  it("offers a payment only while a sale is waiting for one", () => {
    const pays = (state: Parameters<typeof guide>[0]) => guide(state, { sold: false, owing: false }).ways.some((way) => way.do === "full");
    expect(pays("waiting")).toBe(true);
    for (const state of ["ready", "entry", "checking", "heard", "short", "deaf", "sound-off"] as const) expect(pays(state)).toBe(false);
  });
  it("has one main action at most", () => {
    for (const state of ["ready", "waiting", "deaf", "heard"] as const) for (const sold of [true, false]) for (const owing of [true, false]) expect(guide(state, { sold, owing }).ways.filter((way) => way.main).length).toBeLessThanOrEqual(1);
  });
});

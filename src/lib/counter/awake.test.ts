import { describe, expect, it } from "vitest";
import { keepAwake } from "./awake";

/** A phone that says yes or no to keeping its screen on. An iPhone says no until it has been tapped once. */
function phone({ says = true, iphone = false }: { says?: boolean; iphone?: boolean } = {}) {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const told: boolean[] = [], locks: EventTarget[] = [];
  let trusted = !iphone, tapping = false, now = 0, on = says;
  const drop = () => { for (const lock of locks.splice(0)) lock.dispatchEvent(new Event("release")); };
  const lock = {
    request: async () => {
      if (tapping) trusted = true;
      if (!on || !trusted) throw new Error("NotAllowedError");
      const got = Object.assign(new EventTarget(), { release: async () => void locks.splice(locks.indexOf(got), 1) });
      locks.push(got);
      return got as unknown as WakeLockSentinel;
    },
  };
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return {
    page: page as unknown as Document, lock, told, clock: () => now,
    get lit() { return locks.length > 0; },
    last: () => told.at(-1),
    async tap() { tapping = true; page.dispatchEvent(new Event("click")); tapping = false; await settle(); },
    async battery(low: boolean) { on = !low; now += 60_000; if (low) drop(); await settle(); },
    async away() { page.visibilityState = "hidden"; drop(); page.dispatchEvent(new Event("visibilitychange")); await settle(); },
    async back() { page.visibilityState = "visible"; page.dispatchEvent(new Event("visibilitychange")); await settle(); },
    async flicker() { drop(); await settle(); },
    settle,
  };
}
const watch = async (p: ReturnType<typeof phone>) => { const stop = keepAwake((kept) => p.told.push(kept), p); await p.settle(); return stop; };

describe("keeping the screen on", () => {
  it("is quiet when the phone agrees", async () => {
    const p = phone();
    await watch(p);
    expect(p.told).toEqual([true]);
  });

  it("doesn't warn on an iPhone before anybody has tapped, and holds the screen from the first tap", async () => {
    const p = phone({ iphone: true });
    await watch(p);
    expect(p.told).toEqual([]);
    expect(p.lit).toBe(false);
    await p.tap();
    expect(p.told).toEqual([true]);
    expect(p.lit).toBe(true);
  });

  it("warns when the phone refuses a tap, and takes it back when a later tap works", async () => {
    const p = phone({ says: false });
    await watch(p);
    await p.tap();
    expect(p.last()).toBe(false);
    await p.battery(false);
    await p.tap();
    expect(p.last()).toBe(true);
  });

  it("warns at once on a phone that can't do it", async () => {
    const p = phone();
    keepAwake((kept) => p.told.push(kept), { page: p.page });
    expect(p.told).toEqual([false]);
  });

  it("warns when battery saver takes it back in the middle of the day", async () => {
    const p = phone();
    await watch(p);
    await p.battery(true);
    expect(p.last()).toBe(false);
  });

  it("asks again after the phone was put away, without a warning", async () => {
    const p = phone({ iphone: true });
    await watch(p);
    await p.tap();
    await p.away();
    expect(p.lit).toBe(false);
    await p.back();
    expect(p.lit).toBe(true);
    expect(p.told).not.toContain(false);
  });

  it("doesn't ask for ever when the phone says yes and takes it straight back", async () => {
    const p = phone();
    await watch(p);
    await p.flicker();
    expect(p.last()).toBe(false);
    expect(p.lit).toBe(false);
  });

  it("lets go when the counter closes", async () => {
    const p = phone(), stop = await watch(p);
    stop();
    expect(p.lit).toBe(false);
    await p.tap();
    expect(p.lit).toBe(false);
  });
});

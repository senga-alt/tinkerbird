import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SaleOffer } from "../shop/sale-link";
import { createCheckout, ENOUGH_MS, type Checkout, type Keep, type State } from "./checkout";
import { PayError, type Status } from "./server";
import { refused, type Chain, type Wallet } from "./wallets";

const DOLLAR = 10n ** 18n, ME = "0x1111111111111111111111111111111111111111" as const;
let clock = 0, skew = 0, kept: ReturnType<Keep["read"]>, used: boolean, statuses: (Status | Error)[], signed: number, sent: number, shop: Checkout, seen: string[], states: State[];
/** Runs at every pause between two looks at the payment, so a test can act at an exact moment. */
let pause: () => void;
const offer = () => ({ nonce: new Uint8Array(16), due: 2n * DOLLAR, left: 2n * DOLLAR, expiresAt: clock + 900_000, word: "lemon", address: "x", counter: "Front counter" }) as SaleOffer;
const chain = (over: Partial<Chain> = {}): Chain => ({ usdt: async () => 10n * DOLLAR, allowed: async () => 10n * DOLLAR, canAffordToAllow: async () => true, done: async () => true, time: async () => clock, used: async () => ({ used, at: clock + skew }), ...over });
const wallet = (over: Partial<Wallet> = {}): Wallet => ({ address: async () => ME, chainId: async () => 56, useBnbChain: async () => {}, allow: async () => "0xa", sign: async () => { signed += 1; return "0xb"; }, ...over });
const server = (over = {}) => ({ settings: async () => ({}), quote: async () => 0n, send: async () => { sent += 1; return "id"; }, progress: async () => { const s = statuses.length > 1 ? statuses.shift()! : statuses[0]; if (s instanceof Error) throw s; return s; }, ...over });
const open = ({ c = chain(), s = server(), o = offer() } = {}) => {
  shop = createCheckout({
    offer: o, chain: c, server: s as never, refused, now: () => clock, nap: async (ms) => { clock += ms; pause(); await new Promise((r) => setImmediate(r)); },
    make: async (_o, _f, _s, fee) => ({ tag: "0x", total: 2n * DOLLAR + fee, deadline: clock + 300_000, toSign: { message: { nonce: 7n } }, finish: () => ({}) }) as never,
    keep: { read: () => kept, write: (r) => { kept = r; } },
  });
  seen = [];
  states = [];
  shop.subscribe(() => { const st = shop.getState(); states.push(st); seen.push("for" in st ? st.for : "status" in st ? st.status : st.at); });
  return shop;
};
const until = (check: () => void) => vi.waitFor(check, 10_000);
const ends = (at: State["at"]) => until(() => expect(shop.getState().at).toBe(at));
beforeEach(() => { clock = 1_800_000_000_000; skew = 0; kept = null; used = false; signed = sent = 0; pause = () => {}; statuses = [{ status: "completed", transactionHash: "0xcc" }]; });

describe("paying", () => {
  it("goes from the wallet to the chain, and never says sent before the chain has the money", async () => {
    statuses = [{ status: "pending" }, { status: "proofGeneration" }, { status: "completed", transactionHash: "0xcc" }];
    let looks = 0;
    pause = () => { if (seen.at(-1) === "completed" && ++looks === 3) used = true; };
    await open().pay(wallet());
    await ends("sent");
    expect(looks).toBeGreaterThanOrEqual(3);
    expect(shop.getState()).toMatchObject({ tx: "0xcc" });
  });

  it("asks for permission only when it is needed, and only for this amount and its fee", async () => {
    let allowed = 0n;
    const allow = vi.fn(async (_: string, amount: bigint) => { allowed = amount; return "0xa" as const; });
    used = true;
    await open({ c: chain({ allowed: async () => allowed }), s: server({ quote: async () => DOLLAR / 100n }) }).pay(wallet({ allow }));
    expect(allow).toHaveBeenCalledExactlyOnceWith(ME, 2n * DOLLAR + DOLLAR / 100n);
    await ends("sent");
  });
});

describe("before anything is signed", () => {
  const no = Object.assign(new Error("x"), { cause: { code: 4001 } });
  it.each([
    ["no to connecting", { address: async () => { throw no; } }, {}, "refused"],
    ["no to signing", { sign: async () => { throw no; } }, {}, "refused"],
    ["too little USDT", {}, { usdt: async () => DOLLAR }, "usdt"],
    ["no BNB to allow it", {}, { allowed: async () => 0n, canAffordToAllow: async () => false }, "bnb"],
    ["stuck on another network", { chainId: async () => 1 }, {}, "network"],
  ])("stops and says why: %s", async (_n, w, c, why) => {
    await open({ c: chain(c as Partial<Chain>) }).pay(wallet(w as Partial<Wallet>));
    expect(shop.getState()).toMatchObject({ at: "blocked", why });
    expect(sent).toBe(0);
    expect(kept).toBeNull();
  });

  it("signs nothing when AnomaPay has changed its contracts", async () => {
    await open({ s: server({ settings: async () => { throw new PayError("changed", ""); } }) }).pay(wallet());
    expect(shop.getState()).toMatchObject({ why: "changed" });
    expect(signed).toBe(0);
  });

  it("doesn't start, or send, when the sale is about to close", async () => {
    await open({ o: { ...offer(), expiresAt: clock + ENOUGH_MS - 1 } }).pay(wallet());
    expect(shop.getState()).toMatchObject({ why: "closing" });
    await open().pay(wallet({ sign: async () => { clock += 890_000; return "0xb"; } }));
    expect(shop.getState()).toMatchObject({ why: "closing" });
    expect(sent).toBe(0);
  });

  it("pays once, however often the button is pressed", async () => {
    used = true;
    open();
    await Promise.all([shop.pay(wallet()), shop.pay(wallet())]);
    await ends("sent");
    await shop.pay(wallet());
    expect(sent).toBe(1);
  });
});

describe("when something goes wrong after signing", () => {
  it("lets the customer try again only when the chain says the money is still there", async () => {
    statuses = [{ status: "failed" }];
    await open().pay(wallet());
    await ends("failed");
    expect(kept).toBeNull();
  });

  it("calls it sent when the server says failed but the money has left", async () => {
    statuses = [{ status: "failed", transactionHash: "0xcc" }]; used = true;
    await open().pay(wallet());
    await ends("sent");
  });

  it("keeps waiting while nobody answers, until the signature has died", async () => {
    statuses = [new Error("down")];
    await open().pay(wallet());
    const start = clock;
    await ends("failed");
    expect(states).toContainEqual(expect.objectContaining({ at: "moving", lost: true }));
    expect(clock - start).toBeGreaterThan(200_000);
  });

  it("doesn't call it failed when the chain can't be asked", async () => {
    statuses = [{ status: "failed" }];
    await open({ c: chain({ used: async () => { throw new Error("down"); } }) }).pay(wallet());
    await until(() => expect(seen.filter((s) => s === "failed").length).toBeGreaterThan(5));
    expect(shop.getState().at).toBe("moving");
    shop.stop();
  });

  it("carries on after a reload instead of paying again", async () => {
    statuses = [{ status: "proofGeneration" }];
    pause = () => { if (kept?.id) shop.stop(); };
    await open().pay(wallet());
    await until(() => expect(kept?.id).toBe("id"));
    pause = () => {};
    statuses = [{ status: "completed", transactionHash: "0xcc" }]; used = true;
    open().resume();
    await shop.pay(wallet());
    await ends("sent");
    expect(sent).toBe(1);
  });

  it("goes by the chain's clock, not the phone's, before calling a signature dead", async () => {
    skew = -400_000;
    statuses = [new Error("down")];
    await open().pay(wallet());
    const start = clock;
    await ends("failed");
    expect(clock - start).toBeGreaterThan(600_000);
  });

  it("waits when the server gave up on something it had already put on the chain", async () => {
    statuses = [{ status: "failed", transactionHash: "0xcc" }];
    await open().pay(wallet());
    const start = clock;
    await ends("failed");
    expect(clock - start).toBeGreaterThan(200_000);
  });

  it("doesn't trust a lost answer: only an outright no means nothing was taken", async () => {
    await open({ s: server({ send: async () => { throw new PayError("busy", ""); } }) }).pay(wallet());
    const start = clock;
    await ends("failed");
    expect(clock - start).toBeGreaterThan(200_000);
    await open({ s: server({ send: async () => { throw new PayError("refused", ""); } }) }).pay(wallet());
    expect(shop.getState().at).toBe("failed");
  });

  it("throws its signature away when another tab has paid meanwhile", async () => {
    used = true;
    await open().pay(wallet({ sign: async () => { kept = { from: ME, nonce: "9", deadline: clock + 300_000, total: "1", since: clock, id: "other", tx: null }; return "0xb"; } }));
    await ends("sent");
    expect(sent).toBe(0);
  });
});

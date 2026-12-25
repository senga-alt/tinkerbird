import { encodePayAddress } from "@anomaorg/anoma-app-sdk";
import { toBase64 } from "@anomaorg/anoma-app-sdk/primitives";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BNB_USDT } from "../anoma/deployment";
import { prepare } from "../counter/coin";
import { matchSale, type Sale } from "../counter/sale";
import { listeningKey, newSeed } from "../shop/keys";
import { draft, VALID_MS } from "./payment";
import { settings, type Settings } from "./server";

const DOLLAR = 10n ** 18n, FROM = "0x1111111111111111111111111111111111111111", NOW = 1_800_000_000_000;
const pk = `0x02${"fd2a878febe36d6f57169e690bcaf8a928c677e41c6e6217a605d6a4b89a960d"}` as const;
const live: Settings = {
  chainId: 56, enabled: true, protocolAdapterAddress: BNB_USDT.adapter, forwarderAddress: BNB_USDT.forwarder, transferLogicVerifyingKey: BNB_USDT.transferLogic.slice(2),
  feeAuthorityPk: pk, feeDiscoveryPk: pk, feeEncryptionPk: pk, feeNullifierKeyCommitment: `0x${"74df491f5ab2a755887cb75e4c6d6562d237bd13a9ae72f9539e6cd290de994b"}`,
};
let address: string;
beforeAll(async () => { await prepare(); address = encodePayAddress(listeningKey(newSeed(), 1).address); });
const sale = (over: Partial<Sale> = {}): Sale => ({ id: "s", nonce: crypto.getRandomValues(new Uint8Array(16)), word: "lemon", due: 2n * DOLLAR, openedAt: 0, expiresAt: 1, closed: false, paidAt: null, ...over });
const created = (p: ReturnType<Awaited<ReturnType<typeof draft>>["finish"]>) => p.resources.flatMap((r) => ("created" in r ? [r.created.resource] : []));

describe("a payment from an ordinary wallet", () => {
  it("carries the sale's secret, so the counter knows which sale it is for", async () => {
    const s = sale(), other = sale();
    const d = await draft({ ...s, left: s.due, address }, FROM, live, 0n, NOW);
    const [coin] = created(d.finish("0x1234"));
    const seed = Uint8Array.from(atob(coin.randSeed), (c) => c.charCodeAt(0));
    expect((await matchSale(seed, [other, s], address))?.nonce).toBe(s.nonce);
  });

  it("asks the wallet for exactly this amount, this token and this payment, for five minutes", async () => {
    const s = sale(), d = await draft({ ...s, left: DOLLAR, address }, FROM, live, 0n, NOW);
    expect(d.toSign.message).toMatchObject({ permitted: { token: BNB_USDT.token, amount: DOLLAR }, spender: BNB_USDT.forwarder, deadline: BigInt((NOW + VALID_MS) / 1000) });
    const again = await draft({ ...s, left: DOLLAR, address }, FROM, live, 0n, NOW);
    expect(again.toSign.message.nonce).not.toBe(d.toSign.message.nonce);
    expect(again.toSign.message.witness).not.toEqual(d.toSign.message.witness);
  });

  it("adds AnomaPay's fee on top, so the shop gets the full price", async () => {
    const s = sale(), d = await draft({ ...s, left: s.due, address }, FROM, live, DOLLAR / 100n, NOW);
    expect(d.total).toBe(2n * DOLLAR + DOLLAR / 100n);
    expect(created(d.finish("0x1234")).map((c) => BigInt(c.quantity))).toEqual([2n * DOLLAR, DOLLAR / 100n]);
  });

  it("puts the signature in only when there is one", async () => {
    const s = sale(), d = await draft({ ...s, left: s.due, address }, FROM, live, 0n, NOW);
    expect(JSON.stringify(d.finish("0xabcd"), (_, v) => (typeof v === "bigint" ? String(v) : v))).toContain(toBase64(new Uint8Array([0xab, 0xcd])));
  });
});

describe("AnomaPay's settings", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (change: object) => vi.stubGlobal("fetch", async () => Response.json({ configurations: [{ ...live, ...change }] }));
  it("are used while the contracts are the ones we checked", async () => {
    answer({});
    expect((await settings()).chainId).toBe(56);
  });
  it.each([["the contract", { protocolAdapterAddress: FROM }], ["who may take the money", { forwarderAddress: FROM }], ["the rules", { transferLogicVerifyingKey: "ab".repeat(32) }], ["being switched on", { enabled: false }]])("stop everything if %s changed", async (_n, change) => {
    answer(change);
    await expect(settings()).rejects.toMatchObject({ reason: "changed" });
  });
});

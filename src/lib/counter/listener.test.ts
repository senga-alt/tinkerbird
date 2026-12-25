import { createUserKeyringFromIkm, getUserPublicKeysFromKeyring, LEGACY_TRANSFER_LOGIC_REF } from "@anomaorg/anoma-app-sdk";
import { stringToBytes } from "@anomaorg/anoma-app-sdk/primitives";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import receipt from "../../../tests/fixtures/real-payment.json";
import { PAYLOAD_EVENT, prepare, type ChainLog, type ListeningKey } from "./coin";
import type { askNode } from "./confirm";
import { createEar, listen, LOOK_BACK_BLOCKS } from "./listener";

const on = {
  chainId: 56, tokenDecimals: 18, tokenSymbol: "USDC", transferLogic: LEGACY_TRANSFER_LOGIC_REF,
  adapter: "0xfc44b66a39fe6923ad8d3c93bfec369728862b68", forwarder: "0xde6a308ed57af26bff059e6c550bd4908ac1840e", token: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
} as const;
const log = (receipt.logs as ChainLog[]).find((l) => l.topics[0] === PAYLOAD_EVENT)!;
const yes = async () => ({ confirmed: true, by: ["a", "b"] });
const no = async () => ({ confirmed: false, by: ["a"] });

let key: ListeningKey;
const events = { onHeard: vi.fn(), onRefused: vi.fn(), onWaiting: vi.fn(), onUnconfirmed: vi.fn() };
beforeAll(async () => {
  await prepare();
  const ring = createUserKeyringFromIkm(stringToBytes("anoma-pay-example-seed-do-not-use-with-real-funds"), "anoma-pay:keyring-seed");
  key = { secret: ring.encryptionKeyPair.privateKey, address: getUserPublicKeysFromKeyring(ring) };
});
beforeEach(() => void vi.clearAllMocks());

describe("what a counter announces", () => {
  it("announces a payment once, however many feeds report it", async () => {
    const hear = createEar(key, events, { on, confirm: yes });
    await Promise.all([hear(log), hear(log), hear({ ...log })]);
    await hear(log);
    expect(events.onHeard).toHaveBeenCalledTimes(1);
  });

  it("never announces a payment it announced before a reload", async () => {
    await createEar(key, events, { on, confirm: yes, known: [log.topics[1]] })(log);
    expect(events.onHeard).not.toHaveBeenCalled();
  });

  it("isn't fooled into skipping a real payment by a spoiled copy sent first", async () => {
    const hear = createEar(key, events, { on, confirm: yes });
    await hear({ ...log, address: "0x000000000000000000000000000000000000dEaD" });
    expect(events.onRefused).toHaveBeenCalledTimes(1);
    await hear(log);
    expect(events.onHeard).toHaveBeenCalledTimes(1);
  });

  it("isn't stopped by a broken copy, and still hears the real one", async () => {
    const hear = createEar(key, events, { on, confirm: yes });
    for (const blockNumber of ["nonsense", "0x", undefined]) await hear({ ...log, blockNumber } as unknown as ChainLog);
    await hear({ ...log, topics: null } as unknown as ChainLog);
    await hear(log);
    expect(events.onHeard).toHaveBeenCalledTimes(1);
  });

  it("doesn't call an old payment news, even when a live feed sends it", async () => {
    const final = BigInt(log.blockNumber) + 8000n;
    await createEar(key, events, { on, confirm: async () => ({ confirmed: true, by: ["a", "b"], final }) })(log, true);
    expect(events.onHeard).toHaveBeenCalledWith(expect.objectContaining({ live: false, age: 3_600_000 }));
  });

  it("says nothing while only one operator vouches, then speaks when a second does", async () => {
    let asked = 0;
    await createEar(key, events, { on, confirm: () => (++asked < 3 ? no() : yes()) })(log);
    expect(events.onWaiting).toHaveBeenCalledTimes(2);
    expect(events.onHeard).toHaveBeenCalledTimes(1);
  });

  it("asks nodes the same questions about payments that aren't its own", async () => {
    const ring = createUserKeyringFromIkm(crypto.getRandomValues(new Uint8Array(32)), "stranger");
    const stranger = { secret: ring.encryptionKeyPair.privateKey, address: getUserPublicKeysFromKeyring(ring) };
    const asks = async (who: ListeningKey) => {
      const confirm = vi.fn().mockImplementationOnce(no).mockImplementation(yes);
      await createEar(who, events, { on, confirm })(log);
      return confirm.mock.calls;
    };
    expect(await asks(stranger)).toEqual(await asks(key));
    expect(events.onHeard).toHaveBeenCalledTimes(1);
  });

  it("stays silent if a second operator never vouches, and says it couldn't check", async () => {
    await createEar(key, events, { on, confirm: no, retries: 2 })(log);
    expect(events.onHeard).not.toHaveBeenCalled();
    expect(events.onUnconfirmed).toHaveBeenCalledTimes(1);
  });
});

describe("staying caught up", () => {
  const block = BigInt(log.blockNumber);
  let sockets: FakeSocket[] = [];
  class FakeSocket {
    onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: () => void; onerror?: () => void;
    constructor() { sockets.push(this); }
    send() {}
    close() { this.onclose?.(); }
    accept() { this.onmessage?.({ data: JSON.stringify({ id: 1, result: "0x1" }) }); }
  }
  /** A history node at `tip` that holds the real payment, and can be switched off. */
  const history = (tip: bigint) => {
    const node = { tip, down: false, looks: [] as { from: bigint; to: bigint }[] };
    const ask: typeof askNode = async (_operator, method, params) => {
      if (node.down) throw new Error("down");
      if (method === "eth_blockNumber") return `0x${node.tip.toString(16)}`;
      const [{ fromBlock, toBlock }] = params as [{ fromBlock: string; toBlock: string }];
      const [from, to] = [BigInt(fromBlock), BigInt(toBlock)];
      node.looks.push({ from, to });
      return block >= from && block <= to ? [log] : [];
    };
    return { node, ask };
  };
  const all = { ...events, onEars: vi.fn(), onMissed: vi.fn(), onCovered: vi.fn() };
  let stop = () => {};
  beforeEach(() => { sockets = []; vi.stubGlobal("WebSocket", FakeSocket); vi.useFakeTimers(); });
  afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  it("isn't caught up until a failed look back succeeds, and then finds the payment", async () => {
    const { node, ask } = history(block + 100n);
    node.down = true;
    stop = listen(key, all, { on, ask, confirm: yes, since: block - 10n });
    sockets[0].accept();
    await settle();
    expect(all.onEars).toHaveBeenLastCalledWith({ feeds: ["publicnode"], caughtUp: false });
    expect(all.onCovered).not.toHaveBeenCalled();
    node.down = false;
    await settle(5000);
    expect(all.onEars).toHaveBeenLastCalledWith({ feeds: ["publicnode"], caughtUp: true });
    await vi.waitFor(() => expect(all.onHeard).toHaveBeenCalledTimes(1));
  });

  it("finds a payment that a connected feed left out", async () => {
    const { node, ask } = history(block - 5n);
    stop = listen(key, all, { on, ask, confirm: yes });
    sockets[0].accept();
    await settle();
    node.tip = block + 100n;
    await settle(60_000);
    await vi.waitFor(() => expect(all.onHeard).toHaveBeenCalledTimes(1));
  });

  it("doesn't move its mark past a payment it couldn't confirm, and tries it again", async () => {
    let up = false;
    const { ask } = history(block + 500n);
    stop = listen(key, all, { on, ask, confirm: () => (up ? yes() : no()), retries: 0, since: block - 10n });
    sockets[0].accept();
    await vi.waitFor(() => expect(all.onUnconfirmed).toHaveBeenCalled());
    await settle(60_000);
    expect(all.onCovered).toHaveBeenLastCalledWith(block - 1n);
    up = true;
    await settle(60_000);
    await vi.waitFor(() => expect(all.onHeard).toHaveBeenCalledTimes(1));
  });

  it("tries again when the phone couldn't save the payment", async () => {
    const { ask } = history(block + 500n);
    all.onHeard.mockRejectedValueOnce(new Error("storage full"));
    stop = listen(key, all, { on, ask, confirm: yes, since: block - 10n });
    sockets[0].accept();
    await vi.waitFor(() => expect(all.onHeard).toHaveBeenCalledTimes(1));
    await settle(60_000);
    await vi.waitFor(() => expect(all.onHeard).toHaveBeenCalledTimes(2));
    await settle(120_000);
    expect(all.onHeard).toHaveBeenCalledTimes(2);
  });

  it("says which blocks are too old to look up", async () => {
    const tip = block + LOOK_BACK_BLOCKS + 5000n;
    const { ask } = history(tip);
    stop = listen(key, all, { on, ask, confirm: yes, since: block });
    sockets[0].accept();
    await settle();
    expect(all.onMissed).toHaveBeenCalledExactlyOnceWith(block, tip - LOOK_BACK_BLOCKS);
  });

  it("stops being caught up when the last feed drops", async () => {
    const { ask } = history(block - 5n);
    stop = listen(key, all, { on, ask, confirm: yes });
    sockets[0].accept();
    await settle();
    expect(all.onEars).toHaveBeenLastCalledWith({ feeds: ["publicnode"], caughtUp: true });
    sockets[0].close();
    expect(all.onEars).toHaveBeenLastCalledWith({ feeds: [], caughtUp: false });
  });
});

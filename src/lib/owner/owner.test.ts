import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import real from "../../../tests/fixtures/real-payment.json";
import { prepare, type ChainLog } from "../counter/coin";
import { confirmMany, type Operator } from "../counter/confirm";
import { matchSale, saleSeed, wordIn, type Sale } from "../counter/sale";
import { listeningKey, payAddress } from "../shop/keys";
import { SALE_WORDS } from "../voice/words";
import { createCash, type CashRecord } from "./cash";
import { MOST_COINS, pickCoins, priceCashOut, readAddress, keysOf } from "./cash-out";
import { EXECUTED_EVENT, FIRST_PAGE, lookBack, PAGE, patient, plan, readPage, type Seen } from "./history";
import { openLedger, type Taking } from "./ledger";
import { addCounter, cleanName, foundCounters, loadShop, newShop, replacePhone, saveShop } from "./shop";
import { createTill } from "./till";
import { fromWords, newSecret, seedOf, toWords } from "./words";

beforeAll(prepare);
const DOLLAR = 10n ** 18n, TO = "0xA036C0Acd45Eca0633F8F5C18483aef084f68b95" as Address;
const hex = (bytes: string) => Uint8Array.from(bytes.match(/../g)!, (b) => parseInt(b, 16));
const take = (i: number, over: Partial<Taking> = {}): Taking => ({ tag: `0x${i.toString(16).padStart(64, "0")}` as Hex, tx: "0x1", amount: DOLLAR, counter: 1, word: null, at: i, encoded: {} as never, mark: `mark${i}`, spent: false, ...over });

describe("the twelve words", () => {
  // From the standard's own test list.
  it.each([["00000000000000000000000000000000", "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"], ["7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f", "legal winner thank year wave sausage worth useful legal winner thank yellow"], ["ffffffffffffffffffffffffffffffff", "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong"], ["9e885d952ad362caeb4efe34a8e91bd2", "ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic"]])("match the standard for %s", async (secret, words) => {
    expect((await toWords(hex(secret))).join(" ")).toBe(words);
    expect(await fromWords(words)).toEqual({ secret: hex(secret) });
  });
  it("come back the same however they are typed", async () => {
    const secret = newSecret(), words = await toWords(secret);
    expect(await fromWords(`  ${words.map((w, i) => `${i + 1}. ${w.toUpperCase()}`).join("\n")} `)).toEqual({ secret });
  });
  it("say what is wrong", async () => {
    expect(await fromWords("legal winner thenk")).toEqual({ wrong: ["thenk"] });
    expect(await fromWords("legal winner")).toEqual({ count: 2 });
    expect(await fromWords("winner legal thank year wave sausage worth useful legal winner thank yellow")).toEqual({ mixed: true });
  });
  it("always lead to the same shop", async () => {
    const secret = newSecret();
    expect(payAddress(listeningKey(await seedOf(secret), 3))).toBe(payAddress(listeningKey(await seedOf(Uint8Array.from(secret)), 3)));
  });
});

describe("the shop on this phone", () => {
  const store = () => { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }; };
  it("is saved and read back", () => {
    const s = store(), { shop } = addCounter(newShop(newSecret(), 5), "  Front \u0000 counter ", 6);
    expect(shop.counters).toEqual([{ number: 1, name: "Front counter", since: 6, cut: null }]);
    saveShop(shop, s);
    expect(loadShop(s)).toEqual(shop);
  });
  it("is never written over by another shop, or when it can't be read", () => {
    const s = store();
    saveShop(newShop(newSecret()), s);
    expect(() => saveShop(newShop(newSecret()), s)).toThrow(/another shop/);
    s.setItem("tinkerbird.shop", '{"secret":"broken","counters":[]}');
    expect(() => saveShop(newShop(newSecret()), s)).toThrow(/can't be read/);
  });
  it("gives a new phone a new number and keeps the old one, because its money is still there", () => {
    const one = addCounter(newShop(newSecret()), "Bar", 1).shop, two = replacePhone(one, 1, 9);
    expect(two.shop.counters).toEqual([{ number: 1, name: "Bar", since: 1, cut: 9 }, { number: 2, name: "Bar", since: 9, cut: null }]);
    expect(() => replacePhone(two.shop, 1)).toThrow(/already cut off/);
  });
  it("brings counters back as their money is found, once each", () => {
    const shop = foundCounters({ ...newShop(newSecret()), restored: true }, [4, 2, 4], 1);
    expect(shop.counters.map((c) => c.name)).toEqual(["Counter 2", "Counter 4"]);
    expect(foundCounters(shop, [2, 4], 1)).toBe(shop);
    for (let i = 0; i < 40; i += 1) expect([2, 4]).not.toContain(addCounter(shop, "x").counter.number);
  });
  it("cuts names to what a counter can show", () => expect(cleanName("x".repeat(40))).toHaveLength(24));
});

describe("the word a coin carries", () => {
  const sale: Sale = { id: "s", nonce: crypto.getRandomValues(new Uint8Array(16)), word: "spoon", due: DOLLAR, openedAt: 0, expiresAt: 1, closed: false, paidAt: null };
  it("comes out the same, and the counter still finds the sale", async () => {
    for (const word of SALE_WORDS) expect(await wordIn(await saleSeed({ ...sale, word }, "address"))).toBe(word);
    expect(await matchSale(await saleSeed(sale, "address"), [sale], "address")).toBe(sale);
  });
  it("is hidden: two coins for the same sale look unrelated", async () => {
    const ends = new Set(await Promise.all(Array.from({ length: 40 }, async () => (await saleSeed(sale, "address")).slice(16).join())));
    expect(ends.size).toBe(40);
  });
  it("is hardly ever read into a coin made elsewhere", async () => {
    const read = await Promise.all(Array.from({ length: 3000 }, () => wordIn(crypto.getRandomValues(new Uint8Array(32)))));
    expect(read.filter(Boolean).length).toBeLessThan(12);
  });
});

const log = (block: number, topic = EXECUTED_EVENT, data = "0xaa", index = 0) => ({ address: "0x1", topics: [topic, "0x2"], data, transactionHash: `0x${block.toString(16)}`, logIndex: `0x${index}`, blockNumber: `0x${block.toString(16)}`, blockHash: "0x3" }) as Seen;

describe("the shared pages", () => {
  const start = Number(FIRST_PAGE * PAGE);
  it("ask only for whole pages, never for one shop's own stretch", () => {
    const from = FIRST_PAGE * PAGE + 1234n, tip = from + 40_000n, { pages, recent } = plan(from, tip);
    expect(pages[0]).toBe(FIRST_PAGE);
    expect(recent).toBe((pages.at(-1)! + 1n) * PAGE);
    expect(tip - recent).toBeLessThan(PAGE + 300n);
    expect(plan(tip - 5000n, tip)).toEqual({ pages: [], recent: tip - 5000n });
  });
  it("are written from the live node while it still remembers", async () => {
    const asked: string[] = [];
    const page = await readPage(FIRST_PAGE, { ask: async (node, method) => { asked.push(node.name); return method === "eth_blockNumber" ? `0x${(start + 6000).toString(16)}` : [log(start + 2), log(start + 1)]; } });
    expect(page?.map((l) => Number(l.blockNumber))).toEqual([start + 1, start + 2]);
    expect(new Set(asked)).toEqual(new Set(["publicnode"]));
  });
  it("wait until every block in them is settled", async () => {
    expect(await readPage(FIRST_PAGE, { ask: async () => `0x${(start + 5100).toString(16)}` })).toBeNull();
  });
  it("older than that, need two answers that agree: one node leaving a payment out isn't believed", async () => {
    let turn = 0;
    const ask = async (_: Operator, method: string, [q]: unknown[]) => {
      if (method === "eth_blockNumber") return `0x${(start + 50_000).toString(16)}`;
      if (Number((q as { fromBlock: Hex }).fromBlock) !== start) return [];
      return [[], null, [log(start + 7)], [log(start + 7)]][turn++];
    };
    expect(await readPage(FIRST_PAGE, { ask, pauseMs: 0 })).toHaveLength(1);
    await expect(readPage(FIRST_PAGE, { ask: async (_, method) => (method === "eth_blockNumber" ? `0x${(start + 50_000).toString(16)}` : null), pauseMs: 0, tries: 3 })).rejects.toThrow(/no two answers/);
  });
  it("leave nothing out and nothing twice", async () => {
    const from = FIRST_PAGE * PAGE + 10n, tip = from + 22_000n, seen: number[] = [], marks: bigint[] = [];
    await lookBack({ from, tip, lanes: 2, get: async (page) => [log(Number(page * PAGE)), log(Number(page * PAGE) + 4999)], ask: async () => [log(Number(tip))], take: async ({ used }, covered) => { seen.push(used.length); marks.push(covered!); } });
    expect(seen.reduce((a, b) => a + b)).toBe(2 * 4 - 1 + 1); // The first block of the first page is before `from`.
    expect(marks).toEqual([...marks].sort((a, b) => Number(a - b)));
    expect(marks.at(-1)).toBe(tip);
  });
  it("read past one that can't be had, without calling the past complete, and don't read the rest twice", async () => {
    const from = FIRST_PAGE * PAGE, tip = from + 22_000n, lost = FIRST_PAGE + 1n, memory = { done: new Set<bigint>(), live: 0n };
    let there = false;
    const round = async () => {
      const asked: bigint[] = [], used: string[] = [], marks: (bigint | null)[] = [];
      const whole = await lookBack({ from, tip, lanes: 2, memory, get: async (page) => { asked.push(page); if (page === lost && !there) throw new Error("503"); return [log(Number(page * PAGE), EXECUTED_EVENT, `0x${page}`)]; }, ask: async () => [log(Number(tip), EXECUTED_EVENT, "0xnew")], take: async (found, covered) => { used.push(...found.used); marks.push(covered); } });
      return { whole, asked: asked.length, used, last: marks.at(-1) };
    };
    expect(await round()).toMatchObject({ whole: false, asked: 4, last: lost * PAGE - 1n, used: expect.arrayContaining(["0xnew", `0x${lost + 1n}`]) });
    expect(await round()).toMatchObject({ whole: false, asked: 1, last: lost * PAGE - 1n });
    there = true;
    expect(await round()).toMatchObject({ whole: true, asked: 1, last: tip, used: expect.arrayContaining([`0x${lost}`]) });
  });
  it("that are slow come later, and are asked for once", async () => {
    let asked = 0, arrive: (logs: Seen[]) => void = () => {};
    const get = patient(() => { asked += 1; return new Promise((done) => { arrive = done; }); }, { waitMs: 5 });
    await expect(get(1n)).rejects.toThrow(/later/);
    await expect(get(1n)).rejects.toThrow(/later/);
    arrive([log(5)]);
    await new Promise((r) => setTimeout(r));
    expect(await get(1n)).toHaveLength(1);
    expect(asked).toBe(1);
  });
});

describe("checking many payments at once", () => {
  const ops = ["a", "b", "c"].map((name) => ({ name, url: name }));
  const receipt = (l: Seen, logs = [l]) => ({ status: "0x1", blockNumber: l.blockNumber, blockHash: l.blockHash, logs });
  const one = log(100), two = log(101);
  const ask = (lies: Record<string, unknown>) => async (op: Operator, method: string, [tx]: unknown[]) => {
    if (method === "eth_getBlockByNumber") return op.name in lies && lies[op.name] === "down" ? Promise.reject(new Error("down")) : { number: "0xfff" };
    if (op.name in lies) return lies[op.name];
    return tx === one.transactionHash ? receipt(one) : receipt(two);
  };
  it("takes two operators' word", async () => expect(await confirmMany([one, two], { operators: ops, ask: ask({ a: null }) })).toEqual(new Set([one, two])));
  it("doesn't take one's", async () => expect((await confirmMany([one], { operators: ops, ask: ask({ a: null, b: null }) })).size).toBe(0));
  it("says so when too few answer", async () => expect(confirmMany([one], { operators: ops, ask: ask({ a: "down", b: "down" }) })).rejects.toThrow(/too few/));
});

describe("the owner's records", () => {
  it("keep a payment once, and never bring a spent one back", async () => {
    const ledger = await openLedger("t1");
    await ledger.add([take(1), take(2)], () => false, 10n);
    await ledger.add([take(1)], (mark) => mark === "mark1", 20n);
    await ledger.add([take(1)], () => false, null);
    expect((await ledger.takings()).map((t) => [t.mark, t.spent])).toEqual([["mark1", true], ["mark2", false]]);
    expect(await ledger.covered()).toBe(20n);
  });
});

describe("the till", () => {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const settle = () => new Promise((r) => setTimeout(r, 30));
  it("starts a new shop from about now, and an opened one from the beginning", async () => {
    const from: bigint[] = [], tip = FIRST_PAGE * PAGE + 900_000n, now = 1_800_000_000_000;
    for (const [i, since] of [now, 0].entries()) {
      const till = createTill({ seed, ledger: await openLedger(`t2${i}`), numbers: () => [1], since, now: () => now, newest: async () => tip, look: async (o) => { from.push(o.from); return true; } });
      await till.start(); till.stop();
    }
    expect(from).toEqual([tip - 1000n, FIRST_PAGE * PAGE]);
  });
  it("reads on past a payment nobody vouches for, but comes back to it", async () => {
    const ledger = await openLedger("t3"), tip = FIRST_PAGE * PAGE + 9000n, odd = { ...log(Number(tip) - 3500), topics: ["0x1"] } as ChainLog, read: bigint[] = [];
    const till = createTill({ seed, ledger, numbers: () => [1], since: 0, newest: async () => tip, confirm: async () => new Set(), look: async ({ take, from }) => { read.push(from); await take({ payments: [odd], used: [], time: () => 0 }, tip - 3000n); await take({ payments: [], used: [], time: () => 0 }, tip); return true; } });
    await till.start(); till.look(); await settle(); till.stop();
    expect(read).toEqual([FIRST_PAGE * PAGE, tip - 3500n]);
    expect(await ledger.covered()).toBe(tip - 3501n);
  });
  it("shows today's money when an old page is missing, and says so", async () => {
    const ledger = await openLedger("t5"), tip = FIRST_PAGE * PAGE + 9000n;
    let whole = false;
    const till = createTill({ seed, ledger, numbers: () => [1], since: 0, newest: async () => tip, look: async ({ take }) => { await take({ payments: [], used: [], time: () => 0 }, null); return whole; } });
    await till.start();
    expect(till.getState()).toMatchObject({ gap: true, lost: false, upTo: expect.any(Number) });
    expect(await ledger.covered()).toBeUndefined();
    whole = true; till.look(); await settle(); till.stop();
    expect(till.getState().gap).toBe(false);
  });
  it("knows a payment found late was already cashed out", async () => {
    const ledger = await openLedger("t6"), tip = FIRST_PAGE * PAGE + 9000n; let turn = 0;
    const till = createTill({ seed, ledger, numbers: () => [1], since: 0, newest: async () => tip, look: async ({ take }) => { turn += 1; if (turn === 2) await ledger.add([take1], () => false, null); await take({ payments: [], used: turn === 1 ? ["0xffmark1ff"] : [], time: () => 0 }, null); return turn > 1; } });
    const take1 = take(1);
    await till.start(); till.look(); await settle(); till.stop();
    expect((await ledger.takings())[0].spent).toBe(true);
  });
  it("ignores other shops' payments", async () => {
    const logs = (real as unknown as { logs?: ChainLog[] }).logs ?? (Object.values(real).find(Array.isArray) as ChainLog[]);
    const till = createTill({ seed, ledger: await openLedger("t4"), numbers: () => [1, 2], since: 0, newest: async () => FIRST_PAGE * PAGE + 9000n, confirm: async (all) => new Set(all), look: async ({ take, tip }) => { await take({ payments: logs, used: [], time: () => 0 }, tip); return true; } });
    await till.start(); till.stop();
    expect(till.getState()).toMatchObject({ takings: [], lost: false });
  });
});

describe("cashing out", () => {
  it("takes the largest coins first, ten at most, never a spent one", () => {
    const all = [...Array.from({ length: 14 }, (_, i) => take(i, { amount: BigInt(i + 1) * DOLLAR })), take(99, { amount: 500n * DOLLAR, spent: true })];
    expect(pickCoins(all).map((t) => t.amount / DOLLAR)).toEqual([14n, 13n, 12n, 11n, 10n, 9n, 8n, 7n, 6n, 5n]);
    expect(pickCoins(all)).toHaveLength(MOST_COINS);
  });
  it("reads an address, and catches slips", () => {
    expect(readAddress(` ${TO} `)).toBe(TO);
    expect(readAddress(TO.toLowerCase())).toBe(TO);
    expect(readAddress(TO.slice(0, -1) + "6")).toBe("typo");
    expect(readAddress(TO.slice(0, -1))).toBe("wrong");
    expect(readAddress("0x55d398326f99059fF775485246999027B3197955")).toBe("wrong");
    expect(readAddress("0x" + "0".repeat(40))).toBe("wrong");
    expect(readAddress("")).toBe("empty");
  });
  it("won't build one with a spent coin or too many", async () => {
    const of = { to: TO, keys: keysOf(crypto.getRandomValues(new Uint8Array(32))), settings: {} as never };
    await expect(priceCashOut({ ...of, coins: [take(1, { spent: true })] })).rejects.toThrow(/can't be cashed out/);
    await expect(priceCashOut({ ...of, coins: Array.from({ length: 11 }, (_, i) => take(i)) })).rejects.toThrow(/can't be cashed out/);
  });

  const setup = (over: Partial<Parameters<typeof createCash>[0]> = {}) => {
    let record: CashRecord | null = null, clock = 0;
    const gone: string[] = [], keep = { read: () => record, write: (r: CashRecord | null) => { record = r; } };
    const cash = createCash({ settings: async () => ({}) as never, price: async () => DOLLAR / 50n, build: async () => ({}), send: async () => "id", progress: async () => ({ status: "completed", transactionHash: "0xabc" }), spent: async (m) => void gone.push(...m), isSpent: () => false, keep, now: () => clock, nap: async (ms) => { clock += ms; await new Promise((r) => setTimeout(r, 0)); }, ...over });
    const until = (at: string) => new Promise<void>((done) => { const look = () => { if (cash.getState().at === at) done(); }; cash.subscribe(look); look(); });
    return { cash, gone, keep, until };
  };
  it("asks the price, waits for a yes, then sends once", async () => {
    let sent = 0;
    const { cash, gone, until, keep } = setup({ send: async () => { sent += 1; return "id"; } });
    await cash.ask([take(1), take(2)], TO);
    expect(cash.getState()).toMatchObject({ at: "ready", fee: DOLLAR / 50n });
    expect(sent).toBe(0);
    await Promise.all([cash.go(), cash.go()]);
    await until("done");
    expect(cash.getState()).toMatchObject({ total: 2n * DOLLAR - DOLLAR / 50n, tx: "0xabc" });
    expect([sent, gone, keep.read()]).toEqual([1, ["mark1", "mark2"], null]);
  });
  it.each([[DOLLAR, "price"], [DOLLAR / 100n, "small"]] as const)("stops when the fee is %s", async (fee, why) => {
    const { cash } = setup({ price: async () => fee });
    await cash.ask([take(1, { amount: DOLLAR / 100n })], TO);
    expect(cash.getState()).toMatchObject({ at: "blocked", why });
  });
  it("keeps the coins when AnomaPay fails or refuses", async () => {
    for (const over of [{ progress: async () => ({ status: "failed" as const }) }, { send: async () => { throw Object.assign(new Error(), { reason: "refused" }); } }]) {
      const { cash, gone, until } = setup(over);
      await cash.ask([take(1)], TO); await cash.go(); await until("failed");
      expect(gone).toEqual([]);
    }
  });
  it("is done as soon as the chain shows the coins spent, even if AnomaPay stops answering", async () => {
    let looks = 0;
    const { cash, until } = setup({ progress: async () => { throw new Error(); }, isSpent: () => (looks += 1) > 5 });
    await cash.ask([take(1)], TO); await cash.go(); await until("done");
  });
  it("carries on after a reload", async () => {
    const { cash, keep, until } = setup();
    keep.write({ id: "id", to: TO, total: "5", gone: [{ id: "mark1", word: null }], since: 0 });
    cash.resume(); await until("done");
  });
  it("forgets a price that comes after the owner went back", async () => {
    let answer: (fee: bigint) => void = () => {};
    const { cash } = setup({ price: () => new Promise((r) => (answer = r)) });
    const asking = cash.ask([take(1)], TO); await new Promise((r) => setTimeout(r, 0));
    cash.clear(); answer(1n); await asking;
    expect(cash.getState()).toEqual({ at: "idle" });
  });
});

/**
 * Can the chain say whose shop was paid?
 *
 * Takes every payment our own test counters were ever sent (public/payments.json), reads everything BNB Chain shows about
 * each one, and looks for the shop. It does the same to the latest ordinary USDT payments. Then it opens ours with the
 * counters' listening keys, to show they really were theirs. It uses the counter's own code, only reads, and needs no key
 * of yours.
 *
 *     pnpm proof
 */
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";

// The app's files name each other without an ending. Node wants one.
registerHooks({ resolve: (name, from, next) => { try { return next(name, from); } catch (error) { if (name.startsWith(".")) return next(`${name}.ts`, from); throw error; } } });
await import("../tests/wasm.ts");
const { BNB_USDT } = await import("../src/lib/anoma/deployment.ts");
const { openCoin, PAYLOAD_EVENT, prepare } = await import("../src/lib/counter/coin.ts");
const { askNode, confirmMany, KEEPERS } = await import("../src/lib/counter/confirm.ts");
const { inTheOpen, repeats, traces } = await import("../src/lib/demo/stranger.ts");
const { decodePairing } = await import("../src/lib/shop/keys.ts");

const { counters, payments } = JSON.parse(await readFile(new URL("../public/payments.json", import.meta.url), "utf8"));
await prepare();
const keys = new Map(counters.map(({ name, code }) => [name, decodePairing(code).key]));

/** The first operator that knows. */
async function ask(method, ...params) {
  for (const one of [...KEEPERS, ...KEEPERS]) {
    const got = await askNode(one, method, params).catch(() => null);
    if (got !== null) return got;
  }
  throw new Error("No node operator answered. Check the internet, then try again.");
}

/** A wallet sending USDT straight to somebody: `transfer(address,uint256)`. The newest ones in final blocks. */
async function ordinary(many) {
  const found = [];
  for (let block = Number((await ask("eth_getBlockByNumber", "finalized", false)).number); found.length < many; block -= 1) {
    const { transactions } = await ask("eth_getBlockByNumber", `0x${block.toString(16)}`, true);
    for (const { from, to, input } of transactions) {
      if (to?.toLowerCase() !== BNB_USDT.token.toLowerCase() || !/^0xa9059cbb[0-9a-f]{128}/.test(input)) continue;
      found.push({ payer: from, shop: `0x${input.slice(34, 74)}`, amount: BigInt(`0x${input.slice(74, 138)}`) });
    }
  }
  return found.slice(0, many);
}

/** One of ours: what a stranger can read, and what its counter can. */
async function ours({ tx, counter }) {
  const [{ input }, { logs }] = await Promise.all([ask("eth_getTransactionByHash", tx), ask("eth_getTransactionReceipt", tx)]), key = keys.get(counter);
  const coins = (await Promise.all(logs.filter((log) => log.topics[0] === PAYLOAD_EVENT).map(async (log) => ({ log, coin: await openCoin(log, key) })))).filter(({ coin }) => coin && !coin.problems.length);
  return { counter, owner: String(key.address.authorityPublicKey), seen: { input, logs }, open: inTheOpen({ input, logs }), shop: traces({ input, logs }, key.address), log: coins[0]?.log, amount: coins.reduce((sum, { coin }) => sum + coin.amount, 0n) };
}

const all = payments.length, theirs = await ordinary(all), mine = [];
for (let i = 0; i < all; i += 6) mine.push(...(await Promise.all(payments.slice(i, i + 6).map(ours))));
const opened = mine.filter(({ log }) => log), final = await confirmMany(opened.map(({ log }) => log));

// A hash of the address, or a hidden tag, would be in every payment to one counter, or to one owner, and in no other.
const groups = ["counter", "owner"].flatMap((by) => Object.values(Object.groupBy(mine, (one) => one[by]))).filter((group) => group.length > 1);
const tags = groups.reduce((sum, group) => sum + repeats(group.map(({ seen }) => seen), mine.filter((one) => !group.includes(one)).map(({ seen }) => seen)), 0);

const count = (list, test) => list.filter(test).length, row = (name, ...cells) => `  ${name.padEnd(38)}${cells.map((cell) => String(cell).padStart(14)).join("")}`;
const named = count(mine, ({ shop }) => shop.length), open = count(mine, (one) => one.open), cents = Number(mine.reduce((sum, { amount }) => sum + amount, 0n) / 10n ** 14n) / 10_000;
const heard = payments.filter(({ test }) => test === "program").map(({ seconds }) => seconds).sort((a, b) => a - b), half = (heard[heard.length / 2 - 1] + heard[heard.length / 2]) / 2;
console.log(`
Can the chain say whose shop was paid?

What anybody can read on BNB Chain
${row("", "who paid", "how much", "who was paid")}
${row(`the last ${all} ordinary USDT payments`, count(theirs, ({ payer }) => payer), count(theirs, ({ amount }) => amount >= 0n), count(theirs, ({ shop }) => shop))}
${row(`all ${all} payments to our test counters`, open, open, named)}

  The ${open} came from an ordinary wallet, the other ${all - open} from inside AnomaPay.
  We looked for every part of the shop's own address, and for anything else that is in
  every payment to one shop and in no other. Found: ${named + tags || "nothing"}.

What the shop's counter can read, with a key that can only listen
${row(`the same ${all}`, open, opened.length, opened.length)}

  ${cents} USDT in all. Two node operators say ${final.size} of ${all} succeeded and are final.

It costs time. In our test of ${heard.length}, half were heard within ${half.toFixed(1)} seconds, and the slowest took ${heard.at(-1)}.
`);
if (named || tags || opened.length < all || final.size < all) { console.log("This is NOT what we claim. Please tell us."); process.exitCode = 1; }

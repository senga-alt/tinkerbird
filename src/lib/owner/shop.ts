import { MAX_COUNTERS } from "../shop/keys";

/** One spare phone at one counter. A phone that is cut off keeps its number for good, so its money is never lost sight of. */
export type Counter = { number: number; name: string; since: number; cut: number | null };

/** What the owner's phone keeps. `secret` can spend everything, so it never leaves this phone except on paper. */
export type Shop = { secret: Uint8Array<ArrayBuffer>; counters: Counter[]; since: number; /** The twelve words have been written down and checked. */ safe: boolean; /** Opened from the twelve words. The names and numbers it gave out before are not known. */ restored?: true };

const KEPT = "tinkerbird.shop";
export const NAME_LENGTH = 24;

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Null when this phone has no shop. Throws when it has one that can't be read, so nothing is ever written over it. */
export function loadShop(store: Pick<Storage, "getItem"> = localStorage): Shop | null {
  const text = store.getItem(KEPT);
  if (text === null) return null;
  const { secret, ...rest } = JSON.parse(text) as Omit<Shop, "secret"> & { secret: string };
  if (!/^[0-9a-f]{32}$/.test(secret) || !Array.isArray(rest.counters)) throw new Error("This phone's shop can't be read.");
  return { ...rest, secret: Uint8Array.from(secret.match(/../g)!, (pair) => parseInt(pair, 16)) };
}

/** A shop that starts now, with no counters yet. */
export const newShop = (secret: Shop["secret"], now = Date.now()): Shop => ({ secret, counters: [], since: now, safe: false });

export function saveShop(shop: Shop, store: Pick<Storage, "getItem" | "setItem"> = localStorage): Shop {
  const kept = loadShop(store);
  if (kept && hex(kept.secret) !== hex(shop.secret)) throw new Error("This phone already has another shop.");
  store.setItem(KEPT, JSON.stringify({ ...shop, secret: hex(shop.secret) }));
  return shop;
}

/** One line, no invisible characters, no longer than a counter's screen can show. */
export const cleanName = (text: string) => text.replace(/[\p{C}\u2028\u2029]/gu, "").replace(/\s+/g, " ").trim().slice(0, NAME_LENGTH).trim();

/**
 * A number never used before, because an old phone may still be listening with its key. A shop opened from its words
 * can't know which numbers it gave out, so it picks at random.
 */
function nextNumber(shop: Shop): number | null {
  const free = Array.from({ length: MAX_COUNTERS }, (_, i) => i + 1).filter((n) => !shop.counters.some((c) => c.number === n));
  if (!free.length) return null;
  return shop.restored ? free[crypto.getRandomValues(new Uint32Array(1))[0] % free.length] : free[0];
}
export const isFull = (shop: Shop) => nextNumber(shop) === null;

export function addCounter(shop: Shop, name: string, now = Date.now()): { shop: Shop; counter: Counter } {
  const number = nextNumber(shop);
  if (number === null) throw new Error(`A shop can have ${MAX_COUNTERS} counters.`);
  const counter = { number, name: cleanName(name) || "Front counter", since: now, cut: null };
  return { shop: { ...shop, counters: [...shop.counters, counter] }, counter };
}

/**
 * For a lost, stolen or swapped phone. The counter gets a new listening key under the same name. The old phone still
 * hears payments made to its own old codes, and nothing made to the new one. It never could spend.
 */
export function replacePhone(shop: Shop, number: number, now = Date.now()): { shop: Shop; counter: Counter } {
  const old = shop.counters.find((c) => c.number === number);
  if (!old || old.cut !== null) throw new Error("That counter is already cut off.");
  return addCounter({ ...shop, counters: shop.counters.map((c) => (c === old ? { ...c, cut: now } : c)) }, old.name, now);
}

/** After opening a shop from its words: counters come back as their payments are found. */
export function foundCounters(shop: Shop, numbers: Iterable<number>, now = Date.now()): Shop {
  const fresh = [...new Set(numbers)].filter((n) => !shop.counters.some((c) => c.number === n)).sort((a, b) => a - b);
  return fresh.length ? { ...shop, counters: [...shop.counters, ...fresh.map((number) => ({ number, name: `Counter ${number}`, since: now, cut: null }))] } : shop;
}

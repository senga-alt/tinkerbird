import { english } from "viem/accounts";

/**
 * The shop's one secret, written as twelve ordinary words. It is the standard way wallets do it (BIP-39): 128 random
 * bits and a 4-bit check, so most slips of the pen are caught. The words come from the usual English list.
 */
export const newSecret = () => crypto.getRandomValues(new Uint8Array(16));

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

export async function toWords(secret: Uint8Array<ArrayBuffer>): Promise<string[]> {
  if (secret.length !== 16) throw new Error("The shop's secret must be 16 bytes.");
  const all = [...secret].reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
  const bits = (all << 4n) | BigInt((await sha256(secret))[0] >> 4);
  return Array.from({ length: 12 }, (_, i) => english[Number((bits >> BigInt(11 * (11 - i))) & 2047n)]);
}

export const split = (text: string) => text.toLowerCase().normalize("NFKD").split(/[^a-z]+/).filter(Boolean);

export type Read = { secret: Uint8Array<ArrayBuffer> } | { wrong: string[] } | { count: number } | { mixed: true };

/** Reads the words back. Says what is wrong with them in a way somebody holding a piece of paper can use. */
export async function fromWords(text: string): Promise<Read> {
  const words = split(text);
  const wrong = words.filter((word) => !english.includes(word));
  if (wrong.length) return { wrong };
  if (words.length !== 12) return { count: words.length };
  const bits = words.reduce((sum, word) => (sum << 11n) | BigInt(english.indexOf(word)), 0n);
  const secret = Uint8Array.from({ length: 16 }, (_, i) => Number((bits >> BigInt(4 + 8 * (15 - i))) & 255n));
  return (await sha256(secret))[0] >> 4 === Number(bits & 15n) ? { secret } : { mixed: true };
}

/** Other words from the same list, to hide the right one among. */
export const decoys = (word: string, count: number): string[] => {
  const picked = new Set<string>();
  while (picked.size < count) {
    const other = english[crypto.getRandomValues(new Uint32Array(1))[0] % english.length];
    if (other !== word) picked.add(other);
  }
  return [...picked];
};

/** The 32 bytes every key of the shop is made from. */
export async function seedOf(secret: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode("tinkerbird/shop/1") }, key, 256));
}

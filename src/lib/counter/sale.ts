import type { Hex } from "viem";
import { SALE_WORDS, type SaleWord } from "../voice/words";

/**
 * A sale and the payments that belong to it.
 *
 * Payments are matched by a secret tag and never by amount: two customers may owe the same, and an old
 * payment may be shown again. The word is for people to compare; it plays no part in matching.
 */
export type Sale = {
  id: string;
  /** 16 random bytes, known only from this sale's QR code. */
  nonce: Uint8Array<ArrayBuffer>;
  word: string;
  due: bigint;
  openedAt: number;
  expiresAt: number;
  closed: boolean;
  /** When the counter heard the full price. Money for a sale that closed unpaid doesn't set it. */
  paidAt: number | null;
};

/** A payment as the counter remembers it. `saleId` is null when it carried no tag we know. */
export type Payment = {
  tag: Hex; tx: Hex; amount: bigint; saleId: string | null;
  /** When this counter heard it. */
  at: number;
  /** When it became final on the chain, by this phone's clock. */
  landed: number;
  byHand?: true;
  /** The word it carried, when this phone never opened that sale. */
  word?: string;
};

export const TAG_BYTES = 16;
const LABEL = new TextEncoder().encode("tinkerbird/sale/1");

const word32 = (value: bigint) => Uint8Array.from({ length: 32 }, (_, i) => Number((value >> BigInt(8 * (31 - i))) & 255n));

/** The secret both sides work out from the sale's QR code: it binds the sale, the counter and the amount. */
export async function saleTag(sale: Pick<Sale, "nonce" | "due">, counterAddress: string): Promise<Uint8Array<ArrayBuffer>> {
  const parts = [LABEL, sale.nonce, new TextEncoder().encode(counterAddress), word32(sale.due)];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all)).slice(0, TAG_BYTES);
}

/** Two bytes that look random to anyone without the rest of the seed. */
const veil = async (seed: Uint8Array) => {
  const label = new TextEncoder().encode("tinkerbird/word/1"), all = new Uint8Array(label.length + WORD_AT);
  all.set(label);
  all.set(seed.subarray(0, WORD_AT), label.length);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all));
};
const WORD_AT = 30;

/**
 * The private 32 bytes for a payer's coin: the sale's tag, fresh random bytes that keep the coin's contents hidden, and
 * the sale's word, veiled. The counter needs only the tag. The word lets the owner's phone, which never saw the sale,
 * show the same picture. It is a label for people and proves nothing.
 */
export async function saleSeed(sale: Pick<Sale, "nonce" | "due" | "word">, counterAddress: string): Promise<Uint8Array<ArrayBuffer>> {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  seed.set(await saleTag(sale, counterAddress));
  const word = (SALE_WORDS as readonly string[]).indexOf(sale.word);
  if (word < 0) return seed;
  const [a, b] = await veil(seed);
  seed[WORD_AT] = word ^ a;
  seed[WORD_AT + 1] = word ^ b;
  return seed;
}

/** The word a coin carries, if it carries one. A coin made elsewhere looks as if it does about once in 2,600. */
export async function wordIn(seed: Uint8Array): Promise<SaleWord | null> {
  if (seed.length !== 32) return null;
  const [a, b] = await veil(seed), word = seed[WORD_AT] ^ a;
  return word === (seed[WORD_AT + 1] ^ b) ? (SALE_WORDS[word] ?? null) : null;
}

/** Which sale a coin was made for, if any. */
export async function matchSale(seed: Uint8Array, sales: readonly Sale[], counterAddress: string): Promise<Sale | null> {
  for (const sale of sales) {
    const tag = await saleTag(sale, counterAddress);
    if (tag.every((byte, i) => byte === seed[i])) return sale;
  }
  return null;
}

export type Outcome =
  /** The sale is paid. `extra` is what arrived beyond the price. */
  | { kind: "heard"; sale: Sale; arrived: bigint; total: bigint; extra: bigint; payments: number }
  | { kind: "short"; sale: Sale; arrived: bigint; total: bigint; missing: bigint }
  /** The sale had already been paid in full. */
  | { kind: "again"; sale: Sale; arrived: bigint }
  /** It came after the sale was closed or timed out. */
  | { kind: "late"; sale: Sale; arrived: bigint }
  /** A real payment that isn't tied to a sale, for example from the AnomaPay app. Staff match it by hand. */
  | { kind: "loose"; arrived: bigint }
  /** It carries the word of a sale this phone has no record of. Most likely another phone is this counter too. */
  | { kind: "foreign"; word: string; arrived: bigint };

/** Money too small to be for anything, and tied to no sale. It is written down but interrupts nobody, or a prankster could. */
export const isDust = (outcome: Outcome) => (outcome.kind === "loose" || outcome.kind === "foreign") && outcome.arrived < 10n ** 16n;

/** What one new payment means. `earlier` holds the payments already counted, without this one. */
export function settle(payment: Payment, sale: Sale | null, earlier: readonly Payment[]): Outcome {
  const arrived = payment.amount;
  if (!sale) return payment.word ? { kind: "foreign", word: payment.word, arrived } : { kind: "loose", arrived };
  if (sale.paidAt !== null) return { kind: "again", sale, arrived };
  // Judged by when it landed: money sent in time isn't late because the phone was asleep.
  if (sale.closed || payment.landed > sale.expiresAt) return { kind: "late", sale, arrived };
  const before = earlier.filter((p) => p.saleId === sale.id && p.tag !== payment.tag);
  const total = before.reduce((sum, p) => sum + p.amount, arrived);
  if (total < sale.due) return { kind: "short", sale, arrived, total, missing: sale.due - total };
  return { kind: "heard", sale, arrived, total, extra: total - sale.due, payments: before.length + 1 };
}

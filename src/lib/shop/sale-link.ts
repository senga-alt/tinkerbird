import { isValidPayAddress, type PayAddress } from "@anomaorg/anoma-app-sdk";
import { MOST } from "../money";
import { isSaleWord } from "../voice/words";

/**
 * What a sale's QR code holds. It belongs after the `#` of the payment page's link, so no server sees it.
 * `due` is the sale's full price, which its secret tag is made from. `left` is what is still to pay.
 */
export type SaleOffer = { nonce: Uint8Array<ArrayBuffer>; due: bigint; left: bigint; expiresAt: number; word: string; address: string; counter: string };

const toUrl = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromUrl = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const encodeOffer = (o: SaleOffer) =>
  ["1", toUrl(o.nonce), o.due.toString(36), o.left === o.due ? "" : o.left.toString(36), Math.ceil(o.expiresAt / 1000).toString(36), o.word, o.address, toUrl(new TextEncoder().encode(o.counter))].join(".");

const base36 = (text: string) => {
  if (!/^[0-9a-z]{1,20}$/.test(text)) throw new Error("not a number");
  return [...text].reduce((sum, c) => sum * 36n + BigInt(parseInt(c, 36)), 0n);
};

/** Null for anything that isn't exactly what a counter makes. */
export function decodeOffer(code: string): SaleOffer | null {
  try {
    const [version, nonce, due, left, expires, word, address, counter, ...rest] = code.split(".");
    if (version !== "1" || rest.length || !nonce || !due || left === undefined || !expires || !word || !address || counter === undefined) return null;
    const name = new TextDecoder("utf-8", { fatal: true }).decode(fromUrl(counter));
    const offer = { nonce: fromUrl(nonce), due: base36(due), left: base36(left || due), expiresAt: Number(base36(expires)) * 1000, word, address, counter: name };
    const plain = !/[\p{C}\u2028\u2029]/u.test(name) && name.length <= 24;
    const fair = offer.due > 0n && offer.due <= MOST && offer.left > 0n && offer.left <= offer.due;
    return offer.nonce.length === 16 && fair && plain && isSaleWord(word) && isValidPayAddress(address as PayAddress) ? offer : null;
  } catch {
    return null;
  }
}

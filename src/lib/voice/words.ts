/**
 * The words a sale can have. Each is a real thing with its own picture in public/objects and its own
 * recording in public/voice/en, so add to all three or none. Nine letters at most, never green (it would
 * vanish on the paid screen), and no two that look or sound alike across a noisy shop.
 * Coins carry a word by its place in this list, so new ones go at the end and none may move.
 */
export const SALE_WORDS = [
  "lemon", "apple", "banana", "barrel", "boombox", "cake", "camera", "chair", "clock", "croissant",
  "dartboard", "duck", "elephant", "football", "hammer", "hat", "horse", "kettle", "ladder", "lantern",
  "megaphone", "onion", "spoon", "telephone", "ukulele",
] as const;
export type SaleWord = (typeof SALE_WORDS)[number];
export const isSaleWord = (word: string): word is SaleWord => (SALE_WORDS as readonly string[]).includes(word);

/** Recorded lines for everything that isn't a plain "paid". */
export const LINES = {
  "not-paid": "not paid",
  "other-phone": "not for this phone",
  "still-to-pay": "still to pay",
  "now-paid": "now paid",
  extra: "extra",
  "extra-payment": "extra payment",
  "late-payment": "late payment",
  "no-sale-word": "no sale word",
  "sound-check": "sound check",
  "cant-hear": "I can't hear right now",
} as const;
export type Line = keyof typeof LINES;

/** Two sounds that come before the words. The rising one means a sale is paid. The falling one means look at the screen first. */
export const SOUNDS = ["call", "wait"] as const;
export const isSound = (clip: string) => (SOUNDS as readonly string[]).includes(clip);

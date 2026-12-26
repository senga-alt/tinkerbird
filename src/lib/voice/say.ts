import type { Outcome } from "../counter/sale";
import { isSound, LINES, SALE_WORDS, type Line } from "./words";

const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const WORDS = new Set<string>(SALE_WORDS);

/** The most the clips can say, in whole dollars. */
const MAX_DOLLARS = 9_999;

export type Phrase = { clips: string[]; text: string };

function underHundred(n: number): string {
  const tens = TENS[Math.floor(n / 10)];
  if (!tens) return ONES[n] ?? String(n);
  return n % 10 === 0 ? tens : `${tens}-${ONES[n % 10]}`;
}

/**
 * Clip names for a whole number of dollars: ["3-hundred", "and", "7-dollars"].
 * Numbers were recorded with their unit, because "six" or "cents" alone comes out slurred.
 */
function dollarClips(n: number): string[] {
  const thousands = Math.floor(n / 1000);
  const hundreds = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  const clips: string[] = [];
  if (thousands > 0) clips.push(`${thousands}-thousand`);
  if (hundreds > 0) clips.push(`${hundreds}-hundred`);
  if (clips.length === 0) return [n === 1 ? "1-dollar" : `${n}-dollars`];
  return rest > 0 ? [...clips, "and", `${rest}-dollars`] : [...clips, "dollars"];
}

/** The words in a clip: "99-cents" is "ninety-nine cents". */
function clipText(clip: string): string {
  const [, number, unit] = /^(\d+)-(\w+)$/.exec(clip) ?? [];
  return number && unit ? `${underHundred(Number(number))} ${unit}` : clip.replaceAll("-", " ");
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * What the counter says for a payment. `clips` are names of files in
 * public/voice/en. `text` is the caption, and what the phone's own speech reads
 * when `clips` is empty (an amount or a word we have no recording for).
 *
 * Never rounds up. Anything past two decimals is left out of the clips and
 * reported in the text as "and a little more".
 */
export function phrase(amount: bigint, decimals: number, word?: string): Phrase {
  if (amount < 0n) throw new RangeError("amount can't be negative");
  if (!Number.isInteger(decimals) || decimals < 0) throw new RangeError("decimals must be a whole number, 0 or more");

  const scale = 10n ** BigInt(decimals);
  const totalCents = (amount * 100n) / scale;
  const more = totalCents * scale < amount * 100n;
  const dollars = totalCents / 100n;
  const cents = Number(totalCents % 100n);
  const ending = word ? ` ${capital(word)}.` : "";

  if (dollars > BigInt(MAX_DOLLARS)) {
    const figure = `${dollars.toLocaleString("en-US")}.${String(cents).padStart(2, "0")} dollars`;
    return { clips: [], text: `${figure}${more ? ", and a little more" : ""}.${ending}` };
  }

  const parts: string[][] = [];
  if (totalCents === 0n && more) {
    parts.push(["less-than-one-cent"]);
  } else {
    if (dollars > 0n || cents === 0) parts.push(dollarClips(Number(dollars)));
    if (cents > 0) parts.push([cents === 1 ? "1-cent" : `${cents}-cents`]);
  }

  const spoken = parts.map((part) => part.map(clipText).join(" "));
  if (more && totalCents > 0n) spoken.push("and a little more");

  const clips = parts.flat();
  const recorded = word === undefined || word === "" || WORDS.has(word);
  if (word && recorded) clips.push(word);
  return { clips: recorded ? clips : [], text: `${capital(spoken.join(", "))}.${ending}` };
}

/** Seconds of quiet between two clips, so a joined sentence breathes like a spoken one. */
export function pauseBetween(before: string, after: string): number {
  if (isSound(before)) return 0.12;
  if (WORDS.has(after) || after in LINES || before in LINES) return 0.28;
  if (/dollars?$/.test(before)) return 0.12;
  return 0.02;
}

/**
 * What the counter says for each kind of payment. Only a sale that is paid in full gets the plain
 * "Two dollars. Lemon." Everything else names what is different, and what isn't paid says so before any amount: half
 * heard across a shop, "Fifty cents" sounds like money that is there.
 */
export function announcement(outcome: Outcome, decimals: number): Phrase {
  const word = outcome.kind === "loose" || outcome.kind === "foreign" ? undefined : outcome.sale.word.toLowerCase();
  const money = (amount: bigint) => phrase(amount, decimals);
  const line = (name: Line): Phrase => ({ clips: [name], text: `${capital(LINES[name])}.` });
  const parts: Phrase[] = {
    heard: () => {
      if (outcome.kind !== "heard") return [];
      if (outcome.extra > 0n) return [money(outcome.arrived), money(outcome.extra), line("extra")];
      return outcome.payments > 1 ? [money(outcome.arrived), line("now-paid")] : [money(outcome.arrived)];
    },
    short: () => (outcome.kind === "short" ? [line("not-paid"), money(outcome.missing), line("still-to-pay")] : []),
    again: () => [line("extra-payment"), money(outcome.arrived)],
    late: () => [line("late-payment"), money(outcome.arrived)],
    loose: () => [money(outcome.arrived), line("no-sale-word")],
    // No amount and no word: those are for the phone that opened the sale.
    foreign: () => [line("other-phone")],
  }[outcome.kind]();
  if (word) parts.push({ clips: WORDS.has(word) ? [word] : [], text: `${capital(word)}.` });
  const recorded = parts.every((part) => part.clips.length > 0);
  return { clips: recorded ? parts.flatMap((part) => part.clips) : [], text: parts.map((part) => part.text).join(" ") };
}

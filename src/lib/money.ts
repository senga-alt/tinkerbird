import { BNB_USDT } from "./anoma/deployment";

const DECIMALS = BNB_USDT.tokenDecimals;
const UNIT = 10n ** BigInt(DECIMALS);
/** Figures past this many decimals are cut off, never rounded: 1.999999 must not become 2.00. */
const SHOWN = 6;

/** "2.00", "1,250.00", "1.999999". */
export function money(amount: bigint): string {
  const part = (amount % UNIT).toString().padStart(DECIMALS, "0").slice(0, SHOWN).replace(/0+$/, "").padEnd(2, "0");
  return `${(amount / UNIT).toLocaleString("en-US")}.${part}`;
}

/** The same for money still owed, rounded up: when anything is missing, it never reads 0.00. */
export function owed(amount: bigint): string {
  const step = 10n ** BigInt(DECIMALS - SHOWN);
  return money(((amount + step - 1n) / step) * step);
}

/** The most one sale can ask for: what the recorded voice can say. */
export const MOST = 9_999n * UNIT + 99n * (UNIT / 100n);

/** What staff have typed so far, as an amount. Null while it isn't one yet. */
export function typed(text: string): bigint | null {
  const [, whole, part = ""] = /^(\d{1,4})(?:\.(\d{0,2}))?$/.exec(text) ?? [];
  if (whole === undefined) return null;
  const amount = BigInt(whole) * UNIT + BigInt(part.padEnd(2, "0")) * (UNIT / 100n);
  return amount > 0n && amount <= MOST ? amount : null;
}

/** Too much for one sale. The figure stays as typed, because dropping a digit would quietly charge a tenth. */
export const tooMuch = (text: string) => typed(text) === null && Number(text) > 0 && /^\d{5,}/.test(text);

/** The next text after a key is pressed. Keys that would make nonsense do nothing. */
export function press(text: string, key: string): string {
  if (key === "back") return text.slice(0, -1);
  if (key === ".") return text.includes(".") ? text : `${text || "0"}.`;
  const next = text === "0" ? key : text + key;
  return /^\d{1,6}(\.\d{0,2})?$/.test(next) ? next : text;
}

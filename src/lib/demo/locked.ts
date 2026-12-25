import { decodeAbiParameters, type Hex } from "viem";
import paid from "./paid.json";

/** The locked part of the payment the landing page follows, exactly as it stands on BNB Chain. */
export function lockedText(length: number): string {
  const log = paid.receipt.logs[LOCKED_LOG];
  return decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], log.data as Hex)[1].slice(2, 2 + length);
}
/** Which of the payment's events is the coin for the shop. The test opens it with the counter's key to be sure. */
const LOCKED_LOG = 4;

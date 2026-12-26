import { AuthorityVerifyingKey, calculateValueRefFromAuth, type UserPublicKeys } from "@anomaorg/anoma-app-sdk";
import { toHex } from "@anomaorg/anoma-app-sdk/primitives";
import { isAddressEqual, toEventSelector, type Address, type Hex } from "viem";
import { BNB_USDT } from "../anoma/deployment";
import type { ChainLog } from "../counter/coin";

/**
 * What somebody without a key can read about a payment. They have everything the chain has: the transaction, and every
 * event it left behind. They also have the shop's address, because the counter shows it to every customer.
 */
export type Public = { input: Hex; logs: readonly Pick<ChainLog, "address" | "topics" | "data">[] };

const bare = (hex: string) => hex.replace(/^0x/, "").toLowerCase();
const text = ({ input, logs }: Public) => [input, ...logs.flatMap(({ address, topics, data }) => [address, ...topics, data])].map(bare);
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");

/** Everything a shop's address gives away: its four public keys, and the mark AnomaPay makes out of two of them. Needs `prepare()`. */
export const partsOf = (shop: UserPublicKeys): Record<string, string> => ({
  "spending key": bare(toHex(shop.authorityPublicKey)),
  "nullifier key": bare(toHex(shop.nullifierKeyCommitment)),
  "encryption key": bare(toHex(shop.encryptionPublicKey)),
  "discovery key": bare(toHex(shop.discoveryPublicKey)),
  "owner's mark": bare(toHex(Uint8Array.from(calculateValueRefFromAuth(new AuthorityVerifyingKey(shop.authorityPublicKey), toHex(shop.encryptionPublicKey)).toBytes()))),
});

/** Which of those can be read in a payment. Each is looked for whole, without its sign byte, and back to front. */
export function traces(payment: Public, shop: UserPublicKeys): string[] {
  const all = text(payment).join(" ");
  return Object.entries(partsOf(shop)).filter(([, part]) => {
    const short = part.slice(-64), back = short.match(/../g)!.reverse().join("");
    return all.includes(short) || all.includes(back);
  }).map(([name]) => name);
}

/** Eight bytes in a row. Shorter ones repeat by chance. */
const RUN = 16;
const runs = (payment: Public) => new Set(text(payment).flatMap((hex) => Array.from({ length: Math.max(0, (hex.length - RUN) / 2 + 1) }, (_, i) => hex.slice(2 * i, 2 * i + RUN))));

/** How much is in every payment to one shop and in no other. A hash of its address, or a hidden tag, would be counted here. */
export function repeats(shops: readonly Public[], others: readonly Public[]): number {
  const [first, ...rest] = shops.map(runs), known = others.map(runs);
  return [...first].filter((run) => rest.every((one) => one.has(run)) && !known.some((one) => one.has(run))).length;
}

/** Who paid and how much, if the USDT moved in the open. */
export function inTheOpen({ logs }: Public): { payer: Address; amount: bigint } | null {
  const moved = logs.find(({ address, topics }) => topics[0] === TRANSFER && isAddressEqual(address, BNB_USDT.token));
  return moved?.topics[1] ? { payer: `0x${moved.topics[1].slice(-40)}`, amount: BigInt(moved.data) } : null;
}

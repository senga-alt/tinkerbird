import { initSdk, PayloadBuilder, TransferBuilder, type Parameters, type ResolvedIntent, type TokenRegistry, type UserKeyring, type UserPublicKeys } from "@anomaorg/anoma-app-sdk";
import { fromHex } from "@anomaorg/anoma-app-sdk/primitives";
import { NullifierKey, Resource } from "@anomaorg/arm-bindings";
import { getAddress, isAddress, isAddressEqual, zeroAddress, type Address } from "viem";
import { BNB_USDT, PERMIT2 } from "../anoma/deployment";
import { quote, type Settings } from "../pay/server";
import { listeningKey, ownerKeys } from "../shop/keys";
import type { Taking } from "./ledger";

/** AnomaPay's proof failed twice with 21 coins and never with 10 (2026-12-25). */
export const MOST_COINS = 10;
/** More than this for one cash-out isn't AnomaPay's usual price, so ask the owner's phone to stop. Usually 1 to 3 cents. */
export const FEE_CAP = 5n * 10n ** 17n;

const TOKEN = { address: BNB_USDT.token, decimals: BNB_USDT.tokenDecimals, symbol: BNB_USDT.tokenSymbol, network: "bsc" } as unknown as TokenRegistry;

/** The largest coins go first, so one cash-out moves as much as it can. */
export const pickCoins = (takings: readonly Taking[]) => takings.filter((one) => !one.spent).sort((a, b) => (a.amount === b.amount ? a.at - b.at : a.amount > b.amount ? -1 : 1)).slice(0, MOST_COINS);
export const sum = (takings: readonly Taking[]) => takings.reduce((total, one) => total + one.amount, 0n);

/** An address money can be sent to. Mistyped ones are caught when they carry capital letters, which is how wallets show them. */
export function readAddress(text: string): Address | "empty" | "wrong" | "typo" {
  const plain = text.trim();
  if (!plain) return "empty";
  if (!/^0x[0-9a-f]{40}$/i.test(plain)) return "wrong";
  if (!isAddress(plain, { strict: true }) && plain !== plain.toLowerCase()) return "typo";
  const address = getAddress(plain.toLowerCase());
  return [zeroAddress, BNB_USDT.token, BNB_USDT.adapter, BNB_USDT.forwarder, PERMIT2].some((one) => isAddressEqual(one, address)) ? "wrong" : address;
}

/** What it takes to spend: the owner's own keys, and which address each counter used. */
export type Keys = { owner: UserKeyring; address: (counter: number) => UserPublicKeys };
export const keysOf = (seed: Uint8Array<ArrayBuffer>): Keys => ({ owner: ownerKeys(seed), address: (counter) => listeningKey(seed, counter).address });

/**
 * Turns coins from any of the shop's counters into ordinary USDT in one wallet. One signature, made on this phone with
 * the owner's key, covers exactly these coins, this amount and this address. A coin can only be spent once, so sending
 * the same thing twice can't pay twice.
 */
export async function buildCashOut({ coins, to, fee, keys, settings }: { coins: readonly Taking[]; to: Address; fee: bigint; keys: Keys; settings: Settings }): Promise<Parameters> {
  await initSdk();
  const amount = sum(coins) - fee;
  if (!coins.length || coins.length > MOST_COINS || coins.some((one) => one.spent) || amount <= 0n) throw new Error("These coins can't be cashed out together.");
  const { client } = await TransferBuilder.init(settings.transferLogicVerifyingKey);
  const { owner } = keys, nk = new NullifierKey(owner.nullifierKeyPair.nk);
  const feeKeys: UserPublicKeys = { authorityPublicKey: fromHex(settings.feeAuthorityPk), discoveryPublicKey: fromHex(settings.feeDiscoveryPk), encryptionPublicKey: fromHex(settings.feeEncryptionPk), nullifierKeyCommitment: fromHex(settings.feeNullifierKeyCommitment) };
  const intents = [
    ...coins.map((one) => ({ consume: { type: "AnomaAddress", userPublicKeys: keys.address(one.counter), resource: Resource.decode(one.encoded), nullifierKey: nk, token: TOKEN } })),
    { create: { resource: client.createBurnResource({ forwarderAddress: BNB_USDT.forwarder, nullifierKey: nk, quantity: amount, receiverAddress: to, token: BNB_USDT.token }), receiver: { type: "EvmAddress", address: to, quantity: amount, token: TOKEN } } },
    ...(fee > 0n ? [{ create: { resource: client.createTransferResource({ forwarderAddress: BNB_USDT.forwarder, quantity: fee, receiverPublicKeys: feeKeys, token: BNB_USDT.token }), receiver: { type: "AnomaAddress", userPublicKeys: feeKeys, quantity: fee, token: TOKEN } } }] : []),
  ] as unknown as ResolvedIntent[];
  return new PayloadBuilder({ intents }).withAuthorization(owner.authorityKeyPair.privateKey).build();
}

/** What AnomaPay wants for it. The price depends on the shape of the payment, fee included, so it is asked until it settles. */
export async function priceCashOut(of: Omit<CashOut, "fee">, ask: typeof quote = quote): Promise<bigint> {
  let fee = 0n;
  for (let i = 0; i < 5; i += 1) {
    if (fee >= sum(of.coins)) return fee;
    const wanted = await ask(await buildCashOut({ ...of, fee }));
    if (wanted <= fee) return fee;
    fee = wanted;
  }
  throw new Error("AnomaPay's price kept changing.");
}
type CashOut = globalThis.Parameters<typeof buildCashOut>[0];

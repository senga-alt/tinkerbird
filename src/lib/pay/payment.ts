import {
  calculateLabelRef, calculateValueRefFromUserAddress, decodePayAddress, initSdk, PayloadBuilder, TransferBuilder,
  type CreateIntent, type Parameters, type PayAddress, type ResolvedIntent, type TokenRegistry, type UserPublicKeys,
} from "@anomaorg/anoma-app-sdk";
import { fromHex, normalizeHex, toBase64, toHex } from "@anomaorg/anoma-app-sdk/primitives";
import { ActionTree, Digest, NullifierKey, Resource } from "@anomaorg/arm-bindings";
import type { Address, Hex } from "viem";
import { BNB_USDT, PERMIT2 } from "../anoma/deployment";
import { saleSeed } from "../counter/sale";
import type { SaleOffer } from "../shop/sale-link";
import type { Settings } from "./server";

/** A signed payment dies after this long, so a customer whose payment got stuck can be told when it is safe to pay again. */
export const VALID_MS = 5 * 60_000;

const TOKEN = { address: BNB_USDT.token, decimals: BNB_USDT.tokenDecimals, symbol: BNB_USDT.tokenSymbol, network: "bsc" } as unknown as TokenRegistry;

/** What the customer's wallet signs. It names the amount, the token and this exact payment, and nothing else can use it. */
const TYPES = {
  PermitWitnessTransferFrom: [{ name: "permitted", type: "TokenPermissions" }, { name: "spender", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }, { name: "witness", type: "Witness" }],
  TokenPermissions: [{ name: "token", type: "address" }, { name: "amount", type: "uint256" }],
  Witness: [{ name: "actionTreeRoot", type: "bytes32" }],
} as const;

export type Draft = {
  /** The public id of the shop's coin, as it will appear on the chain. */
  tag: Hex;
  /** What leaves the customer's wallet: what is due plus AnomaPay's fee. */
  total: bigint;
  /** After this moment the payment can't go through any more. */
  deadline: number;
  toSign: { domain: { name: "Permit2"; chainId: number; verifyingContract: Address }; types: typeof TYPES; primaryType: "PermitWitnessTransferFrom"; message: { permitted: { token: Address; amount: bigint }; spender: Address; nonce: bigint; deadline: bigint; witness: { actionTreeRoot: Hex } } };
  /** The finished payment. Without a signature it is only good for asking the price. */
  finish: (signature?: Hex) => Parameters;
};

/**
 * A payment straight from an ordinary wallet to one counter, for one sale.
 *
 * The shop's coin carries the sale's secret in its private random field. Only the counter can read it, and that is how
 * it knows which sale was paid. The rest of that field stays random, because it also hides the coin's contents.
 */
export async function draft(offer: Pick<SaleOffer, "nonce" | "due" | "left" | "word" | "address">, from: Address, settings: Settings, fee = 0n, now = Date.now()): Promise<Draft> {
  await initSdk();
  const { client } = await TransferBuilder.init(settings.transferLogicVerifyingKey);
  const random = () => crypto.getRandomValues(new Uint8Array(32));
  const shop = decodePayAddress(offer.address as PayAddress);
  const total = offer.left + fee;

  const coin = (to: UserPublicKeys, quantity: bigint, seed?: Uint8Array): CreateIntent => {
    const plain = client.createTransferResource({ forwarderAddress: BNB_USDT.forwarder, quantity, receiverPublicKeys: to, token: BNB_USDT.token });
    const resource = seed ? Resource.decode({ ...plain.encode(), randSeed: toBase64(seed) }) : plain;
    return { create: { resource, receiver: { type: "AnomaAddress", userPublicKeys: to, quantity, token: TOKEN } } } as unknown as CreateIntent;
  };

  // The money coming in. It exists only inside this payment, so its key is made here and thrown away.
  const once = new NullifierKey(random());
  const incoming = Resource.create(
    Digest.fromHex(settings.transferLogicVerifyingKey.replace(/^0x/, "")), calculateLabelRef(BNB_USDT.forwarder, BNB_USDT.token), total,
    calculateValueRefFromUserAddress(from), true, Digest.fromBytes(random()), once.commit(),
  );
  const permit = { deadline: 0, nonce: "", signature: "" };
  const feeKeys: UserPublicKeys = { authorityPublicKey: fromHex(settings.feeAuthorityPk), discoveryPublicKey: fromHex(settings.feeDiscoveryPk), encryptionPublicKey: fromHex(settings.feeEncryptionPk), nullifierKeyCommitment: fromHex(settings.feeNullifierKeyCommitment) };
  const intents = [
    { consume: { type: "EvmAddress", address: from, token: TOKEN, resource: incoming, nullifierKey: once, permit2Data: permit } },
    coin(shop, offer.left, await saleSeed(offer, offer.address)),
    ...(fee > 0n ? [coin(feeKeys, fee)] : []),
  ] as unknown as ResolvedIntent[];
  const payload = new PayloadBuilder({ intents });
  const tags = (payload as unknown as { tags: () => Digest[] }).tags();

  const nonce = random();
  const deadline = Math.floor((now + VALID_MS) / 1000);
  return {
    tag: `0x${normalizeHex(tags[1].toHex())}`, total, deadline: deadline * 1000,
    toSign: {
      domain: { name: "Permit2", chainId: BNB_USDT.chainId, verifyingContract: PERMIT2 }, types: TYPES, primaryType: "PermitWitnessTransferFrom",
      message: { permitted: { token: BNB_USDT.token, amount: total }, spender: BNB_USDT.forwarder, nonce: BigInt(toHex(nonce)), deadline: BigInt(deadline), witness: { actionTreeRoot: `0x${normalizeHex(new ActionTree(tags).root().toHex())}` } },
    },
    finish: (signature) => {
      Object.assign(permit, { deadline, nonce: toBase64(nonce), signature: signature ? toBase64(fromHex(signature)) : "" });
      return payload.build();
    },
  };
}

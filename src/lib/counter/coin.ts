import {
  AuthorityVerifyingKey,
  calculateLabelRef,
  calculateValueRefFromAuth,
  deserializeResourcesPayload,
  initSdk,
  type EncodedResource,
  type UserPublicKeys,
} from "@anomaorg/anoma-app-sdk";
import { fromHex, normalizeHex, toBase64, toHex } from "@anomaorg/anoma-app-sdk/primitives";
import { decodeAbiParameters, isAddressEqual, toEventSelector, type Address, type Hex } from "viem";
import { BNB_USDT, type Deployment } from "../anoma/deployment";

export const PAYLOAD_EVENT = toEventSelector("ResourcePayload(bytes32,uint256,bytes)");

/** The parts of a chain log a counter needs, exactly as nodes return them. */
export type ChainLog = {
  address: Address;
  topics: readonly Hex[];
  data: Hex;
  transactionHash: Hex;
  logIndex: Hex;
  blockNumber: Hex;
  blockHash: Hex;
};

/** What a counter phone holds. There is no spending key in here, so it has nothing to spend with. */
export type ListeningKey = {
  secret: Uint8Array<ArrayBuffer>;
  address: UserPublicKeys;
};

export const PROBLEMS = {
  contract: "It came from a different contract.",
  mismatch: "Its contents don't match the chain.",
  rules: "It wasn't made under AnomaPay's transfer rules.",
  token: "It isn't USDT.",
  address: "It wasn't made for this counter.",
  unspendable: "The owner could never spend it.",
  temporary: "It isn't a lasting coin.",
  empty: "It's worth nothing.",
} as const;
export type Problem = keyof typeof PROBLEMS;

export type Coin = {
  /** The coin's public id on the chain. Two coins never share one. */
  tag: Hex;
  tx: Hex;
  amount: bigint;
  /** 32 bytes the payer chose. Never public: only the payer, this counter and AnomaPay's server see them. */
  seed: Uint8Array<ArrayBuffer>;
  encoded: EncodedResource;
  /** Every reason not to trust it. A counter speaks only when this is empty. */
  problems: Problem[];
};

const bytes = (hex: Hex) => new Uint8Array(fromHex(hex));
const digest = (value: { toBytes(): Uint8Array }) => toBase64(value.toBytes());
const same = (a: string, b: string) => normalizeHex(a).toLowerCase() === normalizeHex(b).toLowerCase();

let ready: Promise<unknown> | undefined;
/** Loads AnomaPay's WebAssembly once. */
export const prepare = () => (ready ??= Promise.resolve(initSdk()));

/**
 * Tries to open one event with a counter's listening key. Null means it was for somebody else.
 *
 * Opening only shows who a coin was addressed to. Whether it's worth anything is a separate question, so
 * everything inside is compared with what the chain committed to.
 */
export async function openCoin(log: ChainLog, key: ListeningKey, on: Deployment = BNB_USDT): Promise<Coin | null> {
  await prepare();
  const tag = log.topics[1];
  if (log.topics[0] !== PAYLOAD_EVENT || !tag) return null;

  let payload: Hex;
  try {
    [, payload] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], log.data);
  } catch {
    return null;
  }
  const [opened] = await deserializeResourcesPayload(key.secret, [
    { payload, transactionHash: log.transactionHash, transactionTimestamp: 0, chainId: on.chainId },
  ]);
  if (!opened) return null;

  const { encoded, resource } = opened;
  const owner = new AuthorityVerifyingKey(key.address.authorityPublicKey);
  const problems: Problem[] = [];
  const must = (ok: boolean, problem: Problem) => void (ok || problems.push(problem));

  must(isAddressEqual(log.address, on.adapter), "contract");
  must(same(resource.commitment().toHex(), tag), "mismatch");
  must(encoded.logicRef === toBase64(bytes(on.transferLogic)), "rules");
  must(encoded.labelRef === digest(calculateLabelRef(on.forwarder, on.token)), "token");
  must(encoded.valueRef === digest(calculateValueRefFromAuth(owner, toHex(key.address.encryptionPublicKey))), "address");
  must(encoded.nkCommitment === toBase64(key.address.nullifierKeyCommitment), "unspendable");
  must(!encoded.isEphemeral, "temporary");
  must(encoded.quantity > 0n, "empty");

  const seed = Uint8Array.from(atob(encoded.randSeed), (c) => c.charCodeAt(0));
  return { tag, tx: log.transactionHash, amount: encoded.quantity, seed, encoded, problems };
}

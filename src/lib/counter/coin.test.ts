import { Ciphertext, createUserKeyringFromIkm, getUserPublicKeysFromKeyring, LEGACY_TRANSFER_LOGIC_REF, PublicKey, SecretKey } from "@anomaorg/anoma-app-sdk";
import { fromBase64, stringToBytes } from "@anomaorg/anoma-app-sdk/primitives";
import { bytesToHex, decodeAbiParameters, encodeAbiParameters, hexToBytes, type Hex } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import receipt from "../../../tests/fixtures/real-payment.json";
import type { Deployment } from "../anoma/deployment";
import { openCoin, PAYLOAD_EVENT, prepare, type ChainLog, type ListeningKey } from "./coin";

// A real 0.01 USDC payment on BNB Chain to AnomaPay's own published example account, so no private key of ours is needed.
// It was made on AnomaPay's first contracts, hence the different addresses.
const V1: Deployment = {
  chainId: 56,
  adapter: "0xfc44b66a39fe6923ad8d3c93bfec369728862b68",
  forwarder: "0xde6a308ed57af26bff059e6c550bd4908ac1840e",
  transferLogic: LEGACY_TRANSFER_LOGIC_REF,
  token: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
  tokenDecimals: 18,
  tokenSymbol: "USDC",
};
const CENT = 10n ** 16n;
const log = (receipt.logs as ChainLog[]).find((l) => l.topics[0] === PAYLOAD_EVENT)!;

let key: ListeningKey;
let plain: Uint8Array;
let real: NonNullable<Awaited<ReturnType<typeof openCoin>>>;

const payloadOf = (l: ChainLog) => decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], l.data)[1];
/** Seals changed contents to the counter's address. */
const forge = (contents: Uint8Array): ChainLog => {
  const sealed = Ciphertext.encrypt(contents, new PublicKey(key.address.encryptionPublicKey), SecretKey.random()).asWords();
  const out = new Uint8Array(sealed.length * 4);
  sealed.forEach((word, i) => new DataView(out.buffer).setUint32(i * 4, word >>> 0, true));
  return { ...log, data: encodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], [0n, bytesToHex(out)]) };
};
const swap = (from: Uint8Array, to: Uint8Array) => {
  const text = bytesToHex(plain), old = bytesToHex(from).slice(2);
  expect(text).toContain(old);
  return hexToBytes(text.split(old).join(bytesToHex(to).slice(2)) as Hex);
};
const amountBytes = (n: bigint) => Uint8Array.from({ length: 16 }, (_, i) => Number((n >> BigInt(8 * i)) & 255n));
const other = () => crypto.getRandomValues(new Uint8Array(32));

beforeAll(async () => {
  await prepare();
  const example = createUserKeyringFromIkm(stringToBytes("anoma-pay-example-seed-do-not-use-with-real-funds"), "anoma-pay:keyring-seed");
  key = { secret: example.encryptionKeyPair.privateKey, address: getUserPublicKeysFromKeyring(example) };
  plain = Ciphertext.fromBytes(hexToBytes(payloadOf(log))).decrypt(SecretKey.fromHex(bytesToHex(key.secret).slice(2)));
  real = (await openCoin(log, key, V1))!;
});

describe("a counter opening a payment", () => {
  it("accepts a real payment and reads its amount", () => {
    expect(real).toMatchObject({ amount: CENT, problems: [], tag: log.topics[1] });
    expect(real.seed).toHaveLength(32);
  });

  it("can't open a payment meant for another counter", async () => {
    const stranger = createUserKeyringFromIkm(other(), "stranger");
    expect(await openCoin(log, { secret: stranger.encryptionKeyPair.privateKey, address: getUserPublicKeysFromKeyring(stranger) }, V1)).toBeNull();
  });

  it("refuses the same event from a copycat contract", async () => {
    const coin = await openCoin({ ...log, address: "0x000000000000000000000000000000000000dEaD" }, key, V1);
    expect(coin?.problems).toEqual(["contract"]);
  });

  it("refuses a changed amount", async () => {
    const forged = forge(swap(amountBytes(CENT), amountBytes(500n * 10n ** 18n)));
    expect((await openCoin(forged, key, V1))?.problems).toEqual(["mismatch"]);
  });

  it.each([
    ["other transfer rules", "logicRef", "rules"],
    ["another token", "labelRef", "token"],
    ["somebody else's address", "valueRef", "address"],
    ["a coin the owner could never spend", "nkCommitment", "unspendable"],
  ] as const)("refuses a forgery with %s", async (_name, field, problem) => {
    const coin = await openCoin(forge(swap(fromBase64(real.encoded[field]), other())), key, V1);
    expect(coin?.problems).toContain("mismatch");
    expect(coin?.problems).toContain(problem);
  });

  it("ignores rubbish and other events", async () => {
    expect(await openCoin({ ...log, data: "0x1234" }, key, V1)).toBeNull();
    expect(await openCoin({ ...log, topics: [log.topics[1], log.topics[1]] }, key, V1)).toBeNull();
  });
});

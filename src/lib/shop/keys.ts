import {
  createUserKeyringFromIkm,
  decodePayAddress,
  encodePayAddress,
  getUserPublicKeysFromKeyring,
  isValidPayAddress,
  SecretKey,
  type PayAddress,
  type UserKeyring,
} from "@anomaorg/anoma-app-sdk";
import { toHex } from "@anomaorg/anoma-app-sdk/primitives";
import type { ListeningKey } from "../counter/coin";

/**
 * One owner, many counters.
 *
 * Every counter's address carries the owner's spending keys, so only the owner can spend what it receives.
 * It carries the counter's own listening key, so that phone hears its own payments and nothing else.
 * Keys are derived one way: a counter's key reveals neither the owner's seed nor another counter's key.
 */
const DOMAIN = "counter-voice/v1";
export const MAX_COUNTERS = 99;

export const newSeed = () => crypto.getRandomValues(new Uint8Array(32));

const derive = (seed: Uint8Array<ArrayBuffer>, role: string) => {
  if (seed.length !== 32) throw new Error("The owner's seed must be 32 bytes.");
  return createUserKeyringFromIkm(seed, `${DOMAIN}/${role}`);
};

/** The owner's own keys, on the owner's phone only. Collected money goes to this address. */
export const ownerKeys = (seed: Uint8Array<ArrayBuffer>): UserKeyring => derive(seed, "owner");

/** Everything needed to spend what a counter received. Owner's phone only. */
export function counterKeys(seed: Uint8Array<ArrayBuffer>, number: number): UserKeyring {
  if (!Number.isInteger(number) || number < 1 || number > MAX_COUNTERS) throw new Error(`Counters are numbered 1 to ${MAX_COUNTERS}.`);
  const own = derive(seed, `counter/${number}`);
  return { ...ownerKeys(seed), encryptionKeyPair: own.encryptionKeyPair, discoveryKeyPair: own.discoveryKeyPair };
}

/** The part of a counter that may leave the owner's phone. */
export function listeningKey(seed: Uint8Array<ArrayBuffer>, number: number): ListeningKey {
  const keys = counterKeys(seed, number);
  return { secret: keys.encryptionKeyPair.privateKey, address: getUserPublicKeysFromKeyring(keys) };
}

export const payAddress = (key: ListeningKey): PayAddress => encodePayAddress(key.address);

export type Pairing = { number: number; name: string; key: ListeningKey };

const toUrl = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromUrl = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/**
 * What the pairing QR code holds. It belongs after the `#` of a link: browsers never send that part to a server.
 * Whoever sees this code can hear the counter's payments, so it's shown once and never stored.
 */
export const encodePairing = ({ number, name, key }: Pairing) =>
  ["1", number, toUrl(key.secret), payAddress(key), toUrl(new TextEncoder().encode(name.trim().slice(0, 24)))].join(".");

export function decodePairing(code: string): Pairing {
  const broken = new Error("This isn't a counter code. Show the code again on the owner's phone.");
  const [version, number, secret, address, name, ...rest] = code.split(".");
  if (version !== "1" || !/^[1-9]\d?$/.test(number ?? "") || !secret || !address || name === undefined || rest.length) throw broken;
  let pairing: Pairing;
  try {
    if (!isValidPayAddress(address)) throw broken;
    pairing = { number: Number(number), name: new TextDecoder().decode(fromUrl(name)), key: { secret: fromUrl(secret), address: decodePayAddress(address as PayAddress) } };
    const mine = new SecretKey(pairing.key.secret).toPublicKey();
    if (toHex(Uint8Array.from(mine.toBytes())) !== toHex(pairing.key.address.encryptionPublicKey)) throw broken;
  } catch {
    throw broken;
  }
  return pairing;
}

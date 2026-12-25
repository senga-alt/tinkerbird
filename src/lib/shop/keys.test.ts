import { toHex } from "@anomaorg/anoma-app-sdk/primitives";
import { beforeAll, describe, expect, it } from "vitest";
import { prepare } from "../counter/coin";
import { counterKeys, decodePairing, encodePairing, listeningKey, newSeed, ownerKeys, payAddress } from "./keys";

const seed = newSeed();
beforeAll(prepare);

/** Every byte string in a value, as hex, so a leaked key is found wherever it hides. */
const flat = (value: unknown): string =>
  value instanceof Uint8Array ? bare(value) : value && typeof value === "object" ? Object.values(value).map(flat).join("|") : String(value);
const bare = (bytes: Uint8Array) => toHex(Uint8Array.from(bytes)).replace(/^0x/, "");
const decoded = (code: string) => code.split(".").map((part) => { try { return bare(Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return part; } }).join("|");

describe("one owner, many counters", () => {
  it("gives every counter the owner's spending address and its own listening key", () => {
    const [one, two, owner] = [listeningKey(seed, 1), listeningKey(seed, 2), ownerKeys(seed)];
    expect(one.address.authorityPublicKey).toEqual(owner.authorityKeyPair.publicKey);
    expect(one.address.nullifierKeyCommitment).toEqual(two.address.nullifierKeyCommitment);
    expect(one.secret).not.toEqual(two.secret);
    expect(one.secret).not.toEqual(owner.encryptionKeyPair.privateKey);
    expect(payAddress(one)).not.toBe(payAddress(two));
  });

  it("rebuilds the same counters from the same seed", () => {
    expect(payAddress(listeningKey(seed, 7))).toBe(payAddress(listeningKey(Uint8Array.from(seed), 7)));
  });

  it("never puts a spending key in a listening key or a pairing code", () => {
    const all = counterKeys(seed, 1), key = listeningKey(seed, 1);
    const secrets = [seed, all.authorityKeyPair.privateKey, all.nullifierKeyPair.nk, all.discoveryKeyPair.privateKey, all.storageKey].map(bare);
    const leaves = flat(key) + decoded(encodePairing({ number: 1, name: "Front", key }));
    expect(leaves).toContain(bare(key.secret));
    for (const secret of secrets) expect(leaves).not.toContain(secret);
  });

  it("survives the trip through a pairing code", () => {
    const pairing = { number: 3, name: "Caja ñ 2", key: listeningKey(seed, 3) };
    expect(decodePairing(encodePairing(pairing))).toEqual(pairing);
  });

  it.each([["", "empty"], ["hello", "rubbish"], ["2.1.a.b.c", "another version"]])("refuses %j (%s)", (code) => {
    expect(() => decodePairing(code)).toThrow(/counter code/);
  });

  it("refuses a code whose key belongs to another counter's address", () => {
    const code = encodePairing({ number: 1, name: "x", key: { secret: listeningKey(seed, 2).secret, address: listeningKey(seed, 1).address } });
    expect(() => decodePairing(code)).toThrow(/counter code/);
  });
});

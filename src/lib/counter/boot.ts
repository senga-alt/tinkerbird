import { decodePairing, encodePairing, payAddress, type Pairing } from "../shop/keys";
import { VoicePlayer } from "../voice/player";
import { openBook } from "./book";
import { prepare } from "./coin";
import { listen } from "./listener";
import { createPulse, findPlace, isPaused } from "./pulse";
import { createSession } from "./session";

const PAIRED = "tinkerbird.counter";

export type Paired = { kind: "paired"; pairing: Pairing } | { kind: "none" } | { kind: "bad" } | { kind: "taken"; kept: Pairing; fresh: Pairing };

const read = (code: string): Pairing | null => { try { return decodePairing(code); } catch { return null; } };
/** The link that made this phone a counter. It holds the listening key. */
export const linkOf = (pairing: Pairing) => `${location.origin}/counter#${encodePairing(pairing)}`;
export const keep = (pairing: Pairing) => localStorage.setItem(PAIRED, encodePairing(pairing));

/**
 * This phone's pairing: from the link it was just opened with, or from last time. It holds a listening key,
 * so it stays on the phone, and the link is wiped from the address bar. A link for a different counter never
 * replaces the one this phone has: whoever makes this phone listen to their own shop could "pay" themselves.
 *
 * Throws only when AnomaPay's kit can't be loaded. That is the internet's fault, not the code's.
 */
export async function pairing(hash: string): Promise<Paired> {
  await prepare();
  const saved = localStorage.getItem(PAIRED);
  const kept = saved ? read(saved) : null;
  if (hash.length > 1) {
    const fresh = read(hash.slice(1));
    history.replaceState(history.state, "", location.pathname);
    if (!fresh) return kept ? { kind: "paired", pairing: kept } : { kind: "bad" };
    if (kept && payAddress(kept.key) !== payAddress(fresh.key)) return { kind: "taken", kept, fresh };
    keep(fresh);
    return { kind: "paired", pairing: fresh };
  }
  return kept ? { kind: "paired", pairing: kept } : { kind: "none" };
}

/** Everything one counter needs, put together. */
export async function boot({ name, key }: Pairing) {
  const address = payAddress(key);
  // Each counter has its own records, so a phone that changes counters never shows another one's takings.
  const book = await openBook(`tinkerbird.${address.slice(-20)}`, address);
  // Ask the browser not to clear the shop's records when space runs low. It may say no.
  void navigator.storage?.persist?.().catch(() => false);
  const voice = new VoicePlayer();
  voice.warm();
  const session = createSession({ name, key, address, book, voice, hear: listen, beat: createPulse(), shut: isPaused, where: findPlace, online: () => navigator.onLine });
  return { session, level: () => voice.level(), close: () => { session.stop(); book.close(); } };
}

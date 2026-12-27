import type { State } from "../counter/view";

/** What the visitor can do from outside the counter. `real` leaves practice for a shop of their own. */
export type Way = { label: string; do: "full" | "part" | "unplug" | "plug" | "real"; main?: boolean };
export type Guide = { say: string; hint: string; ways: Way[] };

const real: Way = { label: "Open your shop", do: "real", main: true };
const unplug: Way = { label: "Cut the internet", do: "unplug" };

/** What the practice page says beside the counter: who the visitor is right now, and what to try. */
export function guide(state: State, { sold, owing }: { /** Whether a sale has been paid. */ sold: boolean; /** Whether the sale on screen was paid in part. */ owing: boolean }): Guide {
  switch (state) {
    case "connecting": return { say: "One moment.", hint: "The counter is waking up.", ways: [] };
    case "sound-off": return { say: "First, give it a voice.", hint: "Tap Turn sound on. Volume up.", ways: [] };
    case "ready": return sold
      ? { say: "That was a whole sale.", hint: "Now see what it does when it can’t hear.", ways: [unplug, real] }
      : { say: "You’re the shop.", hint: "Tap New sale and type any price.", ways: [] };
    case "entry": return { say: "Any price will do.", hint: "Then tap Start sale.", ways: [] };
    case "waiting": return owing
      ? { say: "Now pay what’s left.", hint: "The counter remembers what has landed.", ways: [{ label: "Pay the rest", do: "full", main: true }] }
      : { say: "Now you’re the customer.", hint: "A real one scans it with a wallet.", ways: [{ label: "Pay half", do: "part" }, { label: "Pay it all", do: "full", main: true }] };
    case "checking": return { say: "It’s on its way.", hint: "Green waits for two node operators. Here they’re pretend, and the wait is shortened.", ways: [] };
    case "heard": case "earlier": return { say: "That’s what your staff hears.", hint: "Tap Done for the next sale.", ways: [] };
    case "short": return { say: "Half isn’t paid.", hint: "It says so first, before any number.", ways: [] };
    case "deaf": return { say: "It says when it can’t hear.", hint: "Silence never passes for “not paid”.", ways: [{ label: "Bring it back", do: "plug", main: true }] };
    default: return { say: "Try anything.", hint: "Nothing here is real money.", ways: [] };
  }
}

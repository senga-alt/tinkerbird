/** A lock given back sooner than this wasn't a yes. */
const TOO_SOON_MS = 1000;

type Lock = Pick<WakeLockSentinel, "release" | "addEventListener">;
type Page = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Keeps the screen on, and says whether the phone agreed. A phone that turns its screen off stops the page, and a
 * stopped counter hears nothing, so a no must never be silent.
 *
 * An iPhone says no until somebody has tapped, so the first no counts only if it answers a tap. Every later tap asks again.
 */
export function keepAwake(tell: (kept: boolean) => void, { lock, page = document, clock = () => performance.now() }: {
  /** Leave it out for a phone that can't do this, or only says it can. */
  lock?: { request: (type: "screen") => Promise<Lock> }; page?: Page; clock?: () => number;
}): () => void {
  let held: Lock | null = null, had = false, over = false;
  const hidden = () => page.visibilityState === "hidden";

  const ask = async (sure: boolean) => {
    if (over || held || hidden()) return;
    if (!lock) return tell(false);
    try {
      const got = await lock.request("screen");
      if (over || held) return void got.release().catch(() => {});
      const since = clock();
      held = got;
      had = true;
      got.addEventListener("release", () => {
        if (held !== got) return;
        held = null;
        // The phone took it back while somebody could still be looking, for example to save its battery.
        if (!over && !hidden() && clock() - since < TOO_SOON_MS) tell(false);
        else void ask(true);
      });
      tell(true);
    } catch {
      if ((sure || had) && !over && !held && !hidden()) tell(false);
    }
  };

  const tapped = () => void ask(true), seen = () => void ask(false);
  page.addEventListener("click", tapped, true);
  page.addEventListener("visibilitychange", seen);
  void ask(false);
  return () => {
    over = true;
    page.removeEventListener("click", tapped, true);
    page.removeEventListener("visibilitychange", seen);
    void held?.release().catch(() => {});
  };
}

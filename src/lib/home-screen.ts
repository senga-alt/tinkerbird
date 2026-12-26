import { SALE_WORDS } from "./voice/words";
import { LAYERS, picture, type Layer } from "./pictures";

/** "ask": the browser can put this page on the home screen when asked. "steps": an iPhone, where only a person can. */
export type Offer = "ask" | "steps" | null;
export type AppPage = "/counter" | "/owner";

type InstallEvent = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };

/** An iPad calls itself a Mac, but no Mac has a touch screen. */
export const isApple = ({ userAgent, maxTouchPoints }: Pick<Navigator, "userAgent" | "maxTouchPoints"> = navigator) =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
/** Opened from the home screen, not in a browser. */
export const isApp = () => matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || Reflect.get(navigator, "standalone") === true;

/** Before iOS 18.4, a page on the home screen was told that its screen would stay on, and then it went off (WebKit bug 254545). */
export const cantStayOn = ({ userAgent }: Pick<Navigator, "userAgent"> = navigator, app = isApp()) => {
  const [, major, minor] = /(?:iPhone|CPU) OS (\d+)_(\d+)/.exec(userAgent) ?? [];
  return app && major !== undefined && Number(major) * 100 + Number(minor) < 1804;
};

/** Chrome's offer. It comes once for each visit and is good for one use, so it is held here while the visitor moves between pages. */
let held: InstallEvent | null = null;

/**
 * Watches whether this page can go on the home screen. The page's manifest is added only now, because Chrome makes its
 * offer as soon as it has read one, and on a slow phone that would be before anybody listens.
 */
export function watchOffer(page: AppPage, tell: (offer: Offer) => void = () => {}): { ask: () => Promise<void>; stop: () => void } {
  // Everything the page loads is counted later, and a counter loads a lot.
  performance.setResourceTimingBufferSize(2000);
  const offered = (event: Event) => { event.preventDefault(); held = event as InstallEvent; tell("ask"); };
  const done = () => { held = null; tell(null); };
  const link = Object.assign(document.createElement("link"), { rel: "manifest", href: `${page}.webmanifest` });
  if (!isApp()) {
    addEventListener("beforeinstallprompt", offered);
    addEventListener("appinstalled", done);
    if (held) tell("ask");
    else if (isApple()) tell("steps");
  }
  // With a manifest, an iPhone would open the counter at a fixed address, without its pairing. Without one it keeps the address on screen.
  if (page !== "/counter" || !isApple()) document.head.append(link);
  return {
    async ask() { const mine = held; if (!mine) return; done(); await mine.prompt(); },
    stop() { removeEventListener("beforeinstallprompt", offered); removeEventListener("appinstalled", done); link.remove(); },
  };
}

/** What a page has loaded so far. Everything it needs has our own address and a name that never changes. */
const loaded = () => performance.getEntriesByType("resource").map(({ name }) => name).filter((name) => name.startsWith(`${location.origin}/_next/static/`));
const pictures = SALE_WORDS.flatMap((word) => (Object.keys(LAYERS) as Layer[]).map((layer) => picture(word, layer)));

/**
 * Keeps a whole copy of this page on the phone, so it opens with no internet. Call it once everything the page can need
 * has been loaded: only files it has seen are kept. True when the copy is complete.
 */
export async function keepOffline(page: AppPage): Promise<boolean> {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return false;
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  const { active } = await navigator.serviceWorker.ready;
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(data === true);
    active!.postMessage({ keep: page, files: [...new Set([...loaded(), ...pictures, `/icons/${page.slice(1)}-192.png?2`])] }, [port2]);
  });
}

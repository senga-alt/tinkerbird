/**
 * For a slow or bad connection, before the page's own scripts are there. It runs as the page is read, so it is plain
 * JavaScript in the page itself. A press on "Hear it" is remembered until the page can act on it. If a file the page
 * can't do without was lost on the way, the page is opened once more, and only once.
 */
function early() {
  let leaving = false;
  const kept = (key: string, value?: string) => { try { if (value !== undefined) sessionStorage.setItem(key, value); return sessionStorage.getItem(key); } catch { return "1"; } };
  const ready = () => "awake" in document.documentElement.dataset;
  // A stylesheet that got lost is null in one browser, empty in another, and can't be read in a third.
  const lost = (link: HTMLLinkElement) => { try { return !link.sheet?.cssRules.length; } catch { return true; } };
  const again = () => {
    if (kept("tinkerbird-again") !== null || !kept("tinkerbird-again", "1")) return false;
    location.reload();
    return leaving = true;
  };
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest?.("[data-hear]");
    if (!button || (ready() && document.readyState === "complete" && !leaving)) return;
    if (!ready()) button.setAttribute("data-early", "");
    kept("tinkerbird-early", "1");
  }, true);
  addEventListener("load", () => {
    const styles = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
    // The press is still kept here, so it carries on after the page has opened again.
    if (styles.some((link) => link.href.startsWith(location.origin) && lost(link)) && again()) return;
    if (ready()) try { sessionStorage.removeItem("tinkerbird-early"); } catch {}
    // Every script has arrived or failed by now. All that is left is to start.
    else setTimeout(() => { if (!ready()) again(); }, 4000);
  });
}

export function Early() {
  // Arriving from another page, everything is here already, and a browser wouldn't run it then anyway.
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `(${early.toString()})()` }} />;
}

/** The page can act now. Tells whether somebody has already pressed. */
export function awake(): boolean {
  document.documentElement.dataset.awake = "";
  document.querySelector("[data-early]")?.removeAttribute("data-early");
  try {
    const pressed = sessionStorage.getItem("tinkerbird-early") !== null;
    sessionStorage.removeItem("tinkerbird-early");
    return pressed;
  } catch { return false; }
}

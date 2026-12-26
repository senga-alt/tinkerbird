/**
 * Lets the counter and the owner's phone open with no internet.
 *
 * Each page keeps one whole copy: its document and every file it loaded. A new document waits in NEXT until all of its
 * files are here too, so a connection that drops half way through an update never leaves a page that can't start.
 * Nothing about payments is kept here, and no other page or address is touched.
 */
const PAGES = ["/counter", "/owner"];
const NEXT = "tinkerbird-next";
const shelf = (page) => `tinkerbird${page.replace("/", "-")}`;
/** On a connection this slow, the copy on the phone is better than waiting. */
const PATIENCE_MS = 4000;

addEventListener("install", () => skipWaiting());
addEventListener("activate", (event) => event.waitUntil(clients.claim()));

addEventListener("fetch", (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate" && PAGES.includes(url.pathname)) return event.respondWith(open(url.pathname, request, event));
  // Files that never change under the same name.
  if (url.pathname.startsWith("/_next/static/")) event.respondWith(caches.match(request.url).then((kept) => kept ?? fetch(request)));
  // Pictures can change, so the network goes first.
  else if (/^\/(objects|icons)\//.test(url.pathname)) event.respondWith(fetch(request).catch(async (error) => (await caches.match(request.url)) ?? Promise.reject(error)));
});

async function open(page, request, event) {
  const kept = await (await caches.open(shelf(page))).match(page), next = await caches.open(NEXT);
  const fresh = fetch(request).then((response) => { if (!response.ok) throw response; return response; });
  let answer;
  try {
    answer = await (kept ? Promise.race([fresh, new Promise((_, late) => setTimeout(late, PATIENCE_MS))]) : fresh);
  } catch (problem) {
    fresh.catch(() => {});
    // The old copy is on screen, so a newer document must not be paired with its files.
    event.waitUntil(next.delete(page));
    return kept ?? (problem instanceof Response ? problem : Response.error());
  }
  event.waitUntil(next.put(page, answer.clone()));
  return answer;
}

/** The page is up and says what it is made of. */
addEventListener("message", (event) => {
  const { keep: page, files } = event.data ?? {};
  if (PAGES.includes(page) && Array.isArray(files)) event.waitUntil(keep(page, files).then(() => true, () => false).then((ok) => event.ports[0]?.postMessage(ok)));
});

async function keep(page, files) {
  const shelfed = await caches.open(shelf(page)), next = await caches.open(NEXT);
  // The very first visit wasn't seen by this worker, so the document is fetched once more.
  const waiting = await next.match(page), first = !waiting && !(await shelfed.match(page));
  const fresh = waiting ?? (first ? await fetch(page) : null);
  const text = fresh ? await fresh.clone().text() : "";
  const all = new Set(files.map((file) => new URL(file, location.origin).href));
  for (const [file] of text.matchAll(/\/_next\/static\/[\w./~-]+\.(?:js|css|woff2)/g)) all.add(new URL(file, location.origin).href);

  const have = new Set((await shelfed.keys()).map((request) => request.url));
  const missing = [...all].filter((file) => !have.has(file));
  await shelfed.addAll(missing);
  if (!fresh) return;
  await shelfed.put(page, fresh);
  await next.delete(page);
  const wanted = new Set([...all, new URL(page, location.origin).href]);
  await Promise.all((await shelfed.keys()).filter((request) => !wanted.has(request.url)).map((request) => shelfed.delete(request)));
}

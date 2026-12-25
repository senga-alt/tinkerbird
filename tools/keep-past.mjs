/**
 * Runs before every build. A page of AnomaPay's past never changes, but a new deployment starts with an empty cache, and
 * the archives that could fill it again turn away anyone who asks quickly. So each deployment takes over the pages the
 * last one already had, as plain files. A page that can't be had now is left to /api/past, so this never stops a build.
 */
import { access, mkdir, writeFile } from "node:fs/promises";

const from = process.env.PAST_FROM ?? "https://tinkerbird.vercel.app", to = "public/past";
/** The same first page as FIRST_PAGE in src/lib/owner/history.ts. */
const FIRST = 28_279, LANES = 4, TRIES = 3, MOST_MS = 240_000;

const until = Date.now() + MOST_MS;
let next = FIRST, end = Infinity, kept = 0;
const missing = [];

async function keep(page) {
  const file = `${to}/${page}.json`;
  if (await access(file).then(() => true, () => false)) return void (kept += 1);
  for (let i = 0; i < TRIES && Date.now() < until; i += 1) {
    const response = await fetch(`${from}/past/${page}.json`, { signal: AbortSignal.timeout(50_000) }).catch(() => null);
    if (response?.status === 404) return void (end = Math.min(end, page));
    const logs = response?.ok ? await response.json().catch(() => null) : null;
    if (Array.isArray(logs)) { await writeFile(file, JSON.stringify(logs)); return void (kept += 1); }
  }
  missing.push(page);
}

await mkdir(to, { recursive: true });
await Promise.all(Array.from({ length: LANES }, async () => { while (next < end && Date.now() < until && missing.length < 20) await keep(next++); }));
console.log(`Pages of the past: ${kept} kept${missing.length ? `, left for later: ${missing.sort().join(", ")}` : ""}.`);

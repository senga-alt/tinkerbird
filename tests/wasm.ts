// Node's fetch can't read file:// URLs, which is how AnomaPay's kit finds its WebAssembly.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("file:")) return real(input, init);
  return new Response(new Uint8Array(await readFile(fileURLToPath(url))), { headers: { "content-type": "application/wasm" } });
};

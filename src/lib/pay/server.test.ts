import { afterEach, describe, expect, it, vi } from "vitest";
import { send } from "./server";

const answers = (...all: (number | "lost")[]) => {
  const call = vi.fn(async () => {
    const next = all.shift();
    if (next === "lost" || next === undefined) throw new TypeError("fetch failed");
    return new Response(next === 200 ? '{"requestId":"id"}' : "no", { status: next });
  });
  vi.stubGlobal("fetch", call);
  vi.stubGlobal("setTimeout", (go: () => void) => { queueMicrotask(go); return 0; });
  return call;
};
afterEach(() => vi.unstubAllGlobals());
const nothing = { resources: [] } as never;

describe("handing a payment over", () => {
  it("tries again when the answer is lost", async () => {
    const call = answers("lost", 503, 200);
    await expect(send(nothing)).resolves.toBe("id");
    expect(call).toHaveBeenCalledTimes(3);
  });
  it("says refused only when the first try is turned away", async () => {
    answers(400);
    await expect(send(nothing)).rejects.toMatchObject({ reason: "refused" });
    answers("lost", 409);
    await expect(send(nothing)).rejects.toMatchObject({ reason: "busy" });
  });
});

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Outcome, Sale } from "../counter/sale";
import { announcement, pauseBetween, phrase } from "./say";
import { LINES, SALE_WORDS, SOUNDS } from "./words";
import { LAYERS, picture, type Layer } from "../pictures";

/** "12.5" to USDT base units, without floating point. */
function usdt(value: string): bigint {
  const [whole = "0", part = ""] = value.split(".");
  return BigInt(whole + part.padEnd(18, "0"));
}
const say = (value: string, word?: string) => phrase(usdt(value), 18, word);

describe("phrase", () => {
  it.each([
    ["2", "Two dollars.", "2-dollars"],
    ["1", "One dollar.", "1-dollar"],
    ["0.05", "Five cents.", "5-cents"],
    ["0.01", "One cent.", "1-cent"],
    ["12.50", "Twelve dollars, fifty cents.", "12-dollars 50-cents"],
    ["1.01", "One dollar, one cent.", "1-dollar 1-cent"],
    ["0", "Zero dollars.", "0-dollars"],
    ["100", "One hundred dollars.", "1-hundred dollars"],
    ["105", "One hundred and five dollars.", "1-hundred and 5-dollars"],
    ["1000", "One thousand dollars.", "1-thousand dollars"],
    ["1001", "One thousand and one dollars.", "1-thousand and 1-dollars"],
    ["1200", "One thousand two hundred dollars.", "1-thousand 2-hundred dollars"],
    [
      "9999.99",
      "Nine thousand nine hundred and ninety-nine dollars, ninety-nine cents.",
      "9-thousand 9-hundred and 99-dollars 99-cents",
    ],
  ])("says %s", (value, text, clips) => {
    expect(say(value)).toEqual({ text, clips: clips.split(" ") });
  });

  it("adds the sale word", () => {
    expect(say("2", "lemon")).toEqual({ text: "Two dollars. Lemon.", clips: ["2-dollars", "lemon"] });
  });

  it("never rounds up", () => {
    expect(say("1.999")).toEqual({
      text: "One dollar, ninety-nine cents, and a little more.",
      clips: ["1-dollar", "99-cents"],
    });
    expect(say("0.999999999999999999").clips).toEqual(["99-cents"]);
    expect(say("0.009")).toEqual({ text: "Less than one cent.", clips: ["less-than-one-cent"] });
  });

  it("works with other decimals", () => {
    expect(phrase(2_500_000n, 6).text).toBe("Two dollars, fifty cents.");
    expect(phrase(3n, 0).text).toBe("Three dollars.");
  });

  it("leaves what it has no clips for to the phone's own speech", () => {
    expect(say("1234567.5", "lemon")).toEqual({ text: "1,234,567.50 dollars. Lemon.", clips: [] });
    expect(say("2", "xylophone")).toEqual({ text: "Two dollars. Xylophone.", clips: [] });
  });

  it("refuses a negative amount", () => {
    expect(() => phrase(-1n, 18)).toThrow(RangeError);
  });
});

describe("clips", () => {
  const manifest: { clips: { file: string; text: string; seconds: number }[] } = JSON.parse(
    readFileSync("public/voice/en/manifest.json", "utf8"),
  );
  const files = new Set(manifest.clips.map((clip) => clip.file));

  it("has both sounds", () => {
    for (const name of SOUNDS) expect(existsSync(`public/voice/${name}.m4a`), name).toBe(true);
  });

  it("has a file for everything it can say", () => {
    const needed = new Set<string>(["less-than-one-cent", ...SALE_WORDS, ...Object.keys(LINES)]);
    for (let n = 0; n < 10_000; n += 1) {
      for (const clip of say(`${n}.${String(n % 100).padStart(2, "0")}`).clips) needed.add(clip);
    }
    for (const clip of needed) {
      expect(files, clip).toContain(`${clip}.m4a`);
      expect(existsSync(`public/voice/en/${clip}.m4a`), clip).toBe(true);
    }
  });
});

describe("sale words", () => {
  it("are all different, short, and have every picture", () => {
    expect(new Set(SALE_WORDS).size).toBe(SALE_WORDS.length);
    for (const word of SALE_WORDS) {
      expect(word.length, word).toBeLessThanOrEqual(9);
      for (const layer of Object.keys(LAYERS) as Layer[]) expect(existsSync(`public${picture(word, layer).split("?")[0]}`), `${word} ${layer}`).toBe(true);
    }
  });

  it("pauses longest before the sale word", () => {
    expect(pauseBetween("dollars", "lemon")).toBeGreaterThan(pauseBetween("2-dollars", "50-cents"));
    expect(pauseBetween("2-dollars", "50-cents")).toBeGreaterThan(pauseBetween("1-hundred", "dollars"));
  });
});

describe("announcement", () => {
  const sale = { word: "lemon", due: usdt("2") } as Sale;
  const said = (outcome: Partial<Outcome> & { kind: Outcome["kind"] }) => announcement({ sale, ...outcome } as Outcome, 18);
  it.each([
    [{ kind: "heard", arrived: usdt("2"), total: usdt("2"), extra: 0n, payments: 1 }, "Two dollars. Lemon."],
    [{ kind: "heard", arrived: usdt("1"), total: usdt("2"), extra: 0n, payments: 2 }, "One dollar. Now paid. Lemon."],
    [{ kind: "heard", arrived: usdt("3"), total: usdt("3"), extra: usdt("1"), payments: 1 }, "Three dollars. One dollar. Extra. Lemon."],
    [{ kind: "short", arrived: usdt("0.5"), total: usdt("0.5"), missing: usdt("1.5") }, "Not paid. One dollar, fifty cents. Still to pay. Lemon."],
    [{ kind: "again", arrived: usdt("2") }, "Extra payment. Two dollars. Lemon."],
    [{ kind: "late", arrived: usdt("2") }, "Late payment. Two dollars. Lemon."],
    [{ kind: "loose", arrived: usdt("2") }, "Two dollars. No sale word."],
    [{ kind: "foreign", word: "lemon", arrived: usdt("2") }, "Not for this phone."],
  ] as const)("says %o", (outcome, text) => {
    const phrase = said(outcome);
    expect(phrase.text).toBe(text);
    expect(phrase.clips.length).toBeGreaterThan(0);
  });
  it("never names an amount before saying that it isn't paid", () => {
    for (const cents of [1n, 50n, 150n]) expect(said({ kind: "short", arrived: usdt("0.5"), total: usdt("0.5"), missing: cents * 10n ** 16n }).clips[0]).toBe("not-paid");
  });
  it("falls back to the phone's own speech as one whole sentence", () => {
    expect(said({ kind: "heard", arrived: usdt("25000"), total: usdt("25000"), extra: 0n, payments: 1 })).toEqual({ clips: [], text: "25,000.00 dollars. Lemon." });
  });
});

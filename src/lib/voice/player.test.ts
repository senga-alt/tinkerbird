import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoicePlayer } from "./player";

let unpacked: number, starts: { at: number; now: number }[], delay: { baseLatency?: number; outputLatency?: number };
/** Just enough of a phone's sound to see when a clip is unpacked and when it is told to start. */
class Phone {
  state = "running";
  sampleRate = 16_000;
  destination = {};
  baseLatency = delay.baseLatency;
  outputLatency = delay.outputLatency;
  private readonly from = performance.now();
  get currentTime() { return (performance.now() - this.from) / 1000; }
  resume = async () => {};
  createAnalyser = () => ({ fftSize: 0, connect: () => {} });
  createBufferSource = () => ({ buffer: null, connect: () => {}, start: (at: number) => starts.push({ at, now: this.currentTime }) });
  decodeAudioData = async () => { unpacked += 1; return { duration: 0.1, sampleRate: 16_000, getChannelData: () => new Float32Array(1600).fill(0.5) }; };
}
beforeEach(() => {
  unpacked = 0; starts = []; delay = {};
  vi.stubGlobal("AudioContext", Phone);
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(8)));
});
afterEach(() => vi.unstubAllGlobals());

const opened = () => { const player = new VoicePlayer(); player.warm(); return player; };
/** How long after being asked the clip was told to start, in milliseconds. */
const wait = async (ms: number) => { await opened().say(["call"], undefined, performance.now() + ms); return (starts[0].at - starts[0].now) * 1000; };

describe("the counter's sounds", () => {
  it("unpacks a clip once, ahead of time", async () => {
    const player = opened();
    await player.ready(["call", "10-cents"]);
    expect(unpacked).toBe(2);
    await player.say(["call", "10-cents"]);
    expect(unpacked).toBe(2);
    expect(starts).toHaveLength(2);
  });

  it("doesn't mind being asked before the sound is on", () => expect(new VoicePlayer().ready(["call"])).resolves.toBeUndefined());

  // Seen on an Android, 2026-12-26: the chime came 0.6 s after the object had landed.
  it("starts early by as much as the speaker is late", async () => {
    expect(await wait(290)).toBeGreaterThan(260);
    starts = []; delay = { baseLatency: 0.02, outputLatency: 0.18 };
    const early = await wait(290);
    expect(early).toBeGreaterThan(60);
    expect(early).toBeLessThan(95);
  });

  it("never starts in the past, however slow the speaker is", async () => {
    delay = { outputLatency: 3 };
    expect(await wait(290)).toBeCloseTo(50, -1);
  });
});

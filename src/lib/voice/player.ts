import { pauseBetween } from "./say";
import { isSound, SOUNDS } from "./words";

type Clip = { file: string; text: string; seconds: number };
type Manifest = { clips: Clip[] };

/** How a sentence was spoken. "failed" means the phone made no sound we know of. */
export type Spoken = "clips" | "speech" | "failed";

/** Goes up whenever a recording is added or changed, or phones would keep the old list. */
const CACHE = "voice-en-3";
const AT_ONCE = 6;
/** Below this a sample counts as quiet: about -46 dB. */
const QUIET = 0.005;

function isManifest(value: unknown): value is Manifest {
  return typeof value === "object" && value !== null && "clips" in value && Array.isArray(value.clips);
}

function after(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Where the sound starts and stops. Browsers disagree on how much padding AAC leaves at each end. */
function soundIn(buffer: AudioBuffer): { from: number; length: number } {
  const samples = buffer.getChannelData(0);
  let first = 0;
  let last = samples.length - 1;
  while (first < last && Math.abs(samples[first] ?? 0) < QUIET) first += 1;
  while (last > first && Math.abs(samples[last] ?? 0) < QUIET) last -= 1;
  const from = Math.max(0, first / buffer.sampleRate - 0.004);
  return { from, length: Math.min(buffer.duration, last / buffer.sampleRate + 0.012) - from };
}

/**
 * Speaks in recorded clips joined with no gaps, and in the phone's own voice if that can't work.
 * Call `unlock()` inside a tap first: phones stay mute until someone touches the page.
 */
export class VoicePlayer {
  private context: AudioContext | undefined;
  private meter: AnalyserNode | undefined;
  private readonly samples = new Float32Array(512);
  private readonly bytes = new Map<string, ArrayBuffer>();
  private readonly decoded = new Map<string, Promise<AudioBuffer>>();
  private readonly texts = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly base: string;

  constructor(base = "/voice") {
    this.base = base;
  }

  /** Must run inside a tap. True when the phone is ready to play clips. */
  async unlock(): Promise<boolean> {
    // Without this an iPhone with its silent switch on plays nothing.
    const session: unknown = Reflect.get(navigator, "audioSession");
    if (typeof session === "object" && session !== null) Reflect.set(session, "type", "playback");

    if ("speechSynthesis" in window) {
      const blank = new SpeechSynthesisUtterance(" ");
      blank.volume = 0;
      window.speechSynthesis.speak(blank);
    }
    if (typeof AudioContext === "undefined") return false;
    const context = this.open();
    const silence = context.createBufferSource();
    silence.buffer = context.createBuffer(1, 1, context.sampleRate);
    silence.connect(context.destination);
    silence.start();
    return this.wake();
  }

  /**
   * Opens the phone's sound without making any. It can hold everything up for a fifth of a second, so it is done before
   * anybody watches, not in the tap. `unlock()` still has to follow.
   */
  warm(): void { if (typeof AudioContext !== "undefined") this.open(); }

  private open(): AudioContext {
    if (this.context && this.context.state !== "closed") return this.context;
    this.context = new AudioContext({ latencyHint: "interactive" });
    this.meter = this.context.createAnalyser();
    this.meter.fftSize = this.samples.length;
    this.meter.connect(this.context.destination);
    return this.context;
  }

  private loud = 0;
  private heardAt = 0;
  /** How loud the recorded voice is at this moment, 0 to 1. The screen moves with it. */
  level(): number {
    if (!this.meter || this.context?.state !== "running") return 0;
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    // It rises at once and falls slowly. Following every syllable would make the surface flicker.
    const loud = Math.min(1, Math.sqrt(sum / this.samples.length) * 2.6), now = performance.now();
    const ease = 1 - Math.exp(-(now - this.heardAt) / (loud > this.loud ? 20 : 300));
    this.heardAt = now;
    return (this.loud += (loud - this.loud) * ease);
  }

  /** Loads every clip so the counter can speak offline. True when nothing is missing. */
  async preload(onProgress?: (done: number, total: number) => void): Promise<boolean> {
    try {
      const manifest: unknown = JSON.parse(new TextDecoder().decode(await this.load("en/manifest.json")));
      if (!isManifest(manifest)) return false;
      for (const clip of manifest.clips) this.texts.set(clip.file.replace(/\.m4a$/, ""), clip.text);
    } catch {
      return false;
    }
    const names = [...SOUNDS, ...this.texts.keys()];
    let next = 0;
    let done = 0;
    const worker = async () => {
      for (let name = names[next++]; name !== undefined; name = names[next++]) {
        const ok = await this.fetchClip(name).then(() => true, () => false);
        if (!ok) continue;
        done += 1;
        onProgress?.(done, names.length);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    // Recordings from before the last change only take up space.
    if ("caches" in globalThis) for (const name of await caches.keys().catch(() => [])) if (name.startsWith("voice-") && name !== CACHE) void caches.delete(name);
    return done === names.length;
  }

  /** Unpacks clips before they are needed. Left until the money lands, it holds a slow phone up for longer than the fall. */
  async ready(clips: readonly string[]): Promise<void> {
    const context = this.context;
    if (context) await Promise.all(clips.map((clip) => this.decode(clip, context).catch(() => undefined)));
  }

  /**
   * Says one sentence. Sentences wait their turn, so two sales never talk over each other.
   * Put "call" or "wait" first for the sound before the words. Pass `text` from `phrase()` so the fallback can read it.
   * `from` is the moment to start, on the `performance.now()` clock, so the chime can meet the object as it lands.
   */
  say(clips: readonly string[], text?: string, from = 0): Promise<Spoken> {
    const turn = this.queue.then(() => this.speak(clips, text, from));
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private async speak(clips: readonly string[], text: string | undefined, from: number): Promise<Spoken> {
    const words = clips.filter((clip) => !isSound(clip));
    if (words.length > 0 || (clips.length > 0 && !text)) {
      if (await this.playClips(clips, from).catch(() => false)) return "clips";
    } else if (clips.length > 0) {
      await this.playClips(clips, from).catch(() => false);
    }
    const line = text ?? words.map((clip) => this.texts.get(clip) ?? clip.replaceAll("-", " ")).join(" ");
    return (await this.speakAloud(line)) ? "speech" : "failed";
  }

  private async playClips(clips: readonly string[], from: number): Promise<boolean> {
    if (!(await this.wake()) || !this.context) return false;
    const context = this.context;
    const buffers = await Promise.all(clips.map((clip) => this.decode(clip, context)));

    // Everything is placed on the audio clock before it starts, so a busy phone can't open a gap. A speaker plays what it
    // is given a little later, a cheap one by a fifth of a second, so it is given everything that much sooner.
    const late = (context.baseLatency || 0) + (context.outputLatency || 0);
    const start = context.currentTime + Math.min(1, Math.max(0.05, (from - performance.now()) / 1000 - late));
    let at = start;
    buffers.forEach((buffer, index) => {
      const before = clips[index - 1];
      const clip = clips[index];
      if (before !== undefined && clip !== undefined) at += pauseBetween(before, clip);
      const sound = soundIn(buffer);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.meter ?? context.destination);
      source.start(at, sound.from, sound.length);
      at += sound.length;
    });

    const deadline = performance.now() + (at - start) * 1000 + 1500;
    while (context.currentTime < at) {
      // A phone call or a locked screen stops the clock. Don't claim the sentence was heard.
      if (performance.now() > deadline) return false;
      await after(40);
    }
    return true;
  }

  private async wake(): Promise<boolean> {
    if (!this.context) return false;
    if (this.context.state !== "running") {
      await Promise.race([this.context.resume().catch(() => undefined), after(600)]);
    }
    return this.context.state === "running";
  }

  private decode(name: string, context: AudioContext): Promise<AudioBuffer> {
    const known = this.decoded.get(name);
    if (known) return known;
    // decodeAudioData empties the buffer it is given, so hand it a copy.
    const work = this.fetchClip(name).then((bytes) => context.decodeAudioData(bytes.slice(0)));
    this.decoded.set(name, work);
    work.catch(() => this.decoded.delete(name));
    return work;
  }

  private async fetchClip(name: string): Promise<ArrayBuffer> {
    const known = this.bytes.get(name);
    if (known) return known;
    const bytes = await this.load(isSound(name) ? `${name}.m4a` : `en/${name}.m4a`);
    this.bytes.set(name, bytes);
    return bytes;
  }

  private async load(path: string): Promise<ArrayBuffer> {
    const url = `${this.base}/${path}`;
    const cache = "caches" in globalThis ? await caches.open(CACHE).catch(() => undefined) : undefined;
    const kept = await cache?.match(url);
    if (kept) return kept.arrayBuffer();
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    await cache?.put(url, response.clone()).catch(() => undefined);
    return response.arrayBuffer();
  }

  private speakAloud(text: string): Promise<boolean> {
    if (!text || !("speechSynthesis" in window)) return Promise.resolve(false);
    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = 0.95;
      const limit = setTimeout(() => {
        window.speechSynthesis.cancel();
        resolve(false);
      }, 3000 + text.length * 150);
      const finish = (heard: boolean) => {
        clearTimeout(limit);
        resolve(heard);
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      window.speechSynthesis.speak(utterance);
    });
  }
}

import { describe, expect, it } from "vitest";
import { lampward } from "./paint";
import { CHANNELS, pitchFor, StudField, type Layout, type Mood } from "./field";

const layout: Layout = { width: 390, height: 844, pitch: 6.5, region: { x: 0, y: 60, w: 390, h: 600 }, clear: [{ x: 20, y: 500, w: 200, h: 60 }], hub: { x: 195, y: 360 } };
const made = (mood: Mood = "still", calm = false) => {
  const field = new StudField();
  field.mood = mood;
  field.calm = calm;
  field.arrange(layout);
  return field;
};
const run = (field: StudField, seconds: number, level = 0) => { let pace = field.step(0); for (let t = 0; t < seconds; t += 1 / 60) pace = field.step(1 / 60, level); return pace; };
const at = (field: StudField, x: number, y: number) => {
  const i = (Math.round((y - field.origin.y) / layout.pitch) * field.cols + Math.round((x - field.origin.x) / layout.pitch)) * CHANNELS;
  return { height: field.data[i]!, light: field.data[i + 1]!, mark: field.data[i + 2]!, presence: field.data[i + 3]! };
};
const brightest = (field: StudField) => { let most = 0; for (let i = 1; i < field.data.length; i += CHANNELS) most = Math.max(most, field.data[i]!); return most; };

describe("the field of studs", () => {
  it("has no studs under words or outside its region", () => {
    const field = made();
    run(field, 0.1);
    expect(at(field, 120, 530).presence).toBe(0);
    expect(at(field, 195, 760).presence).toBe(0);
    expect(at(field, 195, 360).presence).toBe(255);
  });

  it("moves only while the counter is listening or checking, and rests when it can't hear", () => {
    const deaf = made("still");
    expect(run(deaf, 1)).toBe("rest");
    expect(brightest(deaf)).toBe(0);
    const listening = made("listening");
    expect(run(listening, 1)).toBe("slow");
    expect(brightest(listening)).toBeGreaterThan(60);
  });

  it("raises a figure and then holds it still", () => {
    const field = made();
    const cover = new Float32Array(field.cols * field.rows).fill(1);
    field.raise(cover);
    expect(field.step(1 / 60)).toBe("full");
    expect(run(field, 1.2)).toBe("rest");
    expect(at(field, 195, 360).mark).toBeGreaterThan(250);
  });

  it.each([60, 30, 24, 20, 15, 10, 4])("shows the right figure at %i frames a second, and never overshoots much on the way", (fps) => {
    const field = made();
    const cover = new Float32Array(field.cols * field.rows).fill(1);
    let lowest = 255;
    field.raise(cover);
    for (let t = 0; t < 1.5; t += 1 / fps) { field.step(1 / fps); if (t > 0.6) lowest = Math.min(lowest, at(field, 195, 360).mark); }
    expect(lowest).toBeGreaterThan(245);
    field.raise(null);
    for (let t = 0; t < 1.5; t += 1 / fps) field.step(1 / fps);
    expect(at(field, 195, 360).mark).toBeLessThan(4);
  });

  it("keeps a figure clear when a wave passes under it", () => {
    const wave = (raised: boolean) => {
      const field = made("listening");
      if (raised) field.raise(new Float32Array(field.cols * field.rows).fill(1), true);
      run(field, 1);
      return brightest(field);
    };
    expect(wave(true)).toBeLessThan(wave(false) * 0.45);
  });

  it("spreads the paid colour only after something lands", () => {
    const field = made();
    run(field, 0.5);
    expect(field.spread).toBe(0);
    field.land();
    run(field, 0.1);
    const early = field.spread;
    expect(early).toBeGreaterThan(0);
    run(field, 1);
    expect(field.spread).toBeGreaterThan(Math.hypot(390, 844) / 2);
    field.lift();
    expect(field.spread).toBe(0);
  });

  it("moves with the counter's voice, first near the middle and then further out", () => {
    const field = made();
    for (let i = 0; i < 6; i += 1) field.step(1 / 60, 1);
    expect(at(field, 195, 360).light).toBeGreaterThan(200);
    expect(at(field, 195, 120).light).toBe(0);
    for (let i = 0; i < 24; i += 1) field.step(1 / 60, 1);
    expect(at(field, 195, 120).light).toBeGreaterThan(100);
  });

  it("answers a tap where it happened, then settles", () => {
    const field = made();
    field.tap(60, 300);
    field.step(1 / 60);
    field.step(1 / 60);
    expect(at(field, 60, 300).light).toBeGreaterThan(80);
    expect(at(field, 330, 300).light).toBe(0);
    expect(run(field, 1.2)).toBe("rest");
  });

  it("doesn't move at all when less motion is asked for, but still turns green", () => {
    const field = made("checking", true);
    field.step(1 / 60);
    const rings = field.data.slice();
    expect(brightest(field)).toBeGreaterThan(100);
    field.step(1, 1);
    expect(field.data).toEqual(rings);
    field.mood = "still";
    field.tap(60, 300);
    field.raise(new Float32Array(field.cols * field.rows).fill(1));
    field.land();
    expect(field.step(1 / 60, 1)).toBe("rest");
    expect(brightest(field)).toBe(0);
    expect(at(field, 195, 360).mark).toBe(255);
    expect(field.spread).toBeGreaterThan(900);
  });

  it("uses finer studs for longer amounts, within limits", () => {
    expect(pitchFor(null, 390)).toBe(6.5);
    expect(pitchFor(160, 390)).toBe(6.5);
    expect(pitchFor(90, 390)).toBeLessThan(5);
    expect(pitchFor(10, 390)).toBe(4);
  });
});

describe("what the painter is told", () => {
  it("knows for each stud the tallest that could stand between it and the lamp", () => {
    // Three by three, heights only. The lamp is at the upper left.
    const heights = [9, 0, 0, 0, 0, 5, 0, 0, 0], data = new Uint8Array(heights.flatMap((h) => [h, 1, 2, 3])), out = new Uint8Array(data.length);
    lampward(data, out, 3);
    expect(Array.from({ length: 9 }, (_, i) => out[i * 4])).toEqual([9, 9, 0, 9, 9, 5, 0, 0, 5]);
    expect([...out.slice(5, 8)]).toEqual([1, 2, 3]);
  });
});

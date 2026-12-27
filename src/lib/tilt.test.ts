import { expect, test } from "vitest";
import { tilt, type Corners } from "./tilt";

const at = (css: string, x: number, y: number) => {
  const m = css.slice(9, -1).split(",").map(Number), w = m[3]! * x + m[7]! * y + m[15]!;
  return [(m[0]! * x + m[4]! * y + m[12]!) / w, (m[1]! * x + m[5]! * y + m[13]!) / w];
};

test("the corners of the box land on the corners it was given", () => {
  const corners: Corners = [[645.5, 80.4], [847.3, 74.2], [830.4, 524.5], [619, 502.8]];
  const css = tilt(400, 868, corners);
  [[0, 0], [400, 0], [400, 868], [0, 868]].forEach(([x, y], i) => {
    const [px, py] = at(css, x!, y!);
    expect(px).toBeCloseTo(corners[i]![0], 3);
    expect(py).toBeCloseTo(corners[i]![1], 3);
  });
});

test("a box that isn't tilted is only moved and resized", () => {
  const css = tilt(100, 200, [[10, 20], [60, 20], [60, 120], [10, 120]]);
  expect(at(css, 50, 100)).toEqual([35, 70]);
});

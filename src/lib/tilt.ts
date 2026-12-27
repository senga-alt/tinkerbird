export type Corners = readonly (readonly [number, number])[];

/**
 * The CSS matrix that lays a flat box (`width` by `height`, from its top left) onto four corners: top left, top right,
 * bottom right, bottom left. This is how a live screen stands inside a picture of a phone.
 */
export function tilt(width: number, height: number, corners: Corners): string {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners as [[number, number], [number, number], [number, number], [number, number]];
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const all = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / all, h = (dx1 * sy - sx * dy1) / all;
  const across = [x1 - x0 + g * x1, y1 - y0 + g * y1, 0, g].map((n) => n / width), down = [x3 - x0 + h * x3, y3 - y0 + h * y3, 0, h].map((n) => n / height);
  return `matrix3d(${[...across, ...down, 0, 0, 1, 0, x0, y0, 0, 1].map((n) => Number(n.toPrecision(9))).join(", ")})`;
}

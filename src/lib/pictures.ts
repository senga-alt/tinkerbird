/** The layers of a sale's picture and their size in pixels. `small` is for lists. */
export const LAYERS = { object: 1280, small: 200, landed: 640, near: 400 } as const;
export type Layer = keyof typeof LAYERS;

/** Raise this whenever the pictures are redrawn. A phone that keeps them offline only fetches addresses it doesn't have. */
const DRAWN = 2;

export const picture = (word: string, layer: Layer): string => `/objects/${word.toLowerCase()}/${layer}.webp?${DRAWN}`;

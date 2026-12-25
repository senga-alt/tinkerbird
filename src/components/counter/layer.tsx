/** One layer of a sale's picture. Shadow and object share a frame, so they always line up. */
export function Layer({ word, layer, className }: { word: string; layer: "object" | "landed" | "near"; className?: string }) {
  const size = { object: 800, landed: 400, near: 400 }[layer];
  // Drawn as they are: 5 to 25 KB each, already the right size, and wanted at once.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={`/objects/${word.toLowerCase()}/${layer}.webp`} width={size} height={size} alt="" draggable={false} />;
}

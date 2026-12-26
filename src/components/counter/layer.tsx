import { LAYERS, picture, type Layer as Name } from "@/lib/pictures";

/** One layer of a sale's picture. Shadow and object share a frame, so they always line up. */
export function Layer({ word, layer, className }: { word: string; layer: Name; className?: string }) {
  // Drawn as they are: already the right size, and wanted at once.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={picture(word, layer)} width={LAYERS[layer]} height={LAYERS[layer]} alt="" draggable={false} />;
}

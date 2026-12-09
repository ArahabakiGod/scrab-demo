import { FLAT_HEAP, type Heap } from "./heap";
import { LUMP_MIX, renderFlatHeap, TEXTURED } from "./flatHeap";

export interface HeapJob {
  id: number;
  heap: Heap;
  scale: number;
  seed: string;
  materials: (Uint8ClampedArray | null)[];
  priorities: number[];
  skip: boolean[];
  colors: string[];
  tilePx: number;
  look: { textured: typeof TEXTURED; lumpMix: typeof LUMP_MIX };
}

self.onmessage = (e: MessageEvent<HeapJob>) => {
  const { id, heap, scale, seed, materials, priorities, skip, colors, tilePx, look } = e.data;
  Object.assign(TEXTURED, look.textured);
  Object.assign(LUMP_MIX, look.lumpMix);
  const at = (g: string) => heap.kinds.indexOf(g);
  const rgba = renderFlatHeap(heap, 1, scale, seed, (g) => colors[at(g)] ?? "#c8a878", {
    skip: (g) => skip[at(g)] ?? false,
    shadow: false,
    material: (g) => materials[at(g)] ?? undefined,
    priority: (g) => priorities[at(g)] ?? 0,
    tilePx,
  }, FLAT_HEAP);
  (self as unknown as Worker).postMessage({ id, rgba }, [rgba.buffer]);
};

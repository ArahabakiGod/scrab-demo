// Screen positions of what a tutorial hint points at. Phaser scenes know where cells, finds and map points are; the UI does not, so a scene registers a resolver function here on create and removes it on close.

export interface Anchor {
  x: number;
  y: number;
  r: number;
}

export const anchors: {
  dig: ((target: { kind: "cell" | "item"; n: number }) => Anchor | null) | null;
  hub: ((id: string) => Anchor | null) | null;
} = { dig: null, hub: null };

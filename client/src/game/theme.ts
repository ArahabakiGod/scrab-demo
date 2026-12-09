export const GAME_WIDTH = 720;
export const GAME_HEIGHT = 1280;

export const Colors = {
  sand: 0xf3e3c3,
  sandDark: 0xe2cb9f,
  sandDeep: 0xc9ac78,
  sandHole: 0x9c7f52,
  sea: 0x4fb7b3,
  seaDeep: 0x2f8f9a,
  leaf: 0x6aa84f,
  leafDark: 0x4d7f39,
  trunk: 0x9b6b43,
  coral: 0xf07f5a,
  coralDark: 0xc95c3c,
  outline: 0x5b3a29,
  locked: 0xb9b2a6,
  white: 0xffffff,
} as const;

export function fitText(text: { width: number; style: { fontSize: string | number }; setFontSize(size: number): unknown }, maxWidth: number, minSize = 12) {
  let size = parseInt(String(text.style.fontSize), 10);
  while (text.width > maxWidth && size > minSize) text.setFontSize(--size);
}

export const TextStyle = {
  fontFamily: "Nunito, system-ui, sans-serif",
  color: "#5b3a29",
} as const;

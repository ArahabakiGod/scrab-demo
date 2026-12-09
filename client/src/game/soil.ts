export type SoilVariant = "sand" | "earth";

export const SOIL = { variant: "sand" as SoilVariant, tilePx: 320, floorShade: 0.045 };

export const SOIL_THEMES = {
  sand: { id: "sand", art: "ambient_dug_sand", ink: "#342014", softInk: "#44291a" },
  earth: { id: "earth", art: "ambient_dug_earth", ink: "#fff2d6", softInk: "#ffe9c2" },
} as const;

export function soilTheme() {
  const preview = import.meta.env?.DEV && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("soil") : null;
  return SOIL_THEMES[preview === "sand" || preview === "earth" ? preview : SOIL.variant];
}

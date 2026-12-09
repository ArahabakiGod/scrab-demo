import { homeLabData, type HomeDef, type HomeLabData } from "./data";
import { createHomeSpace } from "./home-space";

const FRAME_SIDES = [0.28, -0.28, 0.1, -0.1, 0.38, -0.38, 0];
const FRAME_LIFTS = [0.78, 0.9, 0.62];

export function homeLabFor(home: HomeDef): HomeLabData {
  const [width, depth] = home.floor;
  const base: HomeLabData = {
    ...homeLabData,
    room: { width, depth, height: home.wall_cm },
    shelves: home.shelves.map((s) => ({
      x: (s.x0 + s.x1) / 2 - width / 2,
      y: s.h,
      z: -depth / 2 + s.depth / 2,
      width: s.x1 - s.x0,
      depth: s.depth,
    })),
  };
  const withFrame = (side: number, lift: number): HomeLabData => ({
    ...base,
    initial: homeLabData.initial.map((p) =>
      p.id === "frame"
        ? { ...p, x: width * side, z: home.wall_cm * lift }
        : { ...p },
    ),
  });
  for (const lift of FRAME_LIFTS)
    for (const side of FRAME_SIDES) {
      const data = withFrame(side, lift);
      if (createHomeSpace(data).validateHomeLab(data.initial).ok) return data;
    }
  return withFrame(FRAME_SIDES[0]!, FRAME_LIFTS[0]!);
}

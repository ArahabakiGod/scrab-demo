import type { CrabAppearance } from "@scrab/shared/appearance";
import { CRAB_FRAME } from "./crabFrame";
import { createCrabRig, type CrabRig } from "./crabRig";

export interface CrabLook {
  canvas: HTMLCanvasElement;
  rig: CrabRig;
}

export async function renderCrab(appearance: CrabAppearance): Promise<CrabLook> {
  const rig = await createCrabRig(appearance);
  const canvas = document.createElement("canvas");
  canvas.width = CRAB_FRAME.width; canvas.height = CRAB_FRAME.height;
  canvas.getContext("2d")!.drawImage(rig.output, 0, 0);
  return { canvas, rig };
}

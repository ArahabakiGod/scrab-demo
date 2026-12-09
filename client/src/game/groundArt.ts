import type { GroundDef } from "@scrab/shared/data";
import type { Rng } from "@scrab/shared/rng";

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f);
  return `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
}

export function paintDust(
  ctx: CanvasRenderingContext2D,
  g: GroundDef,
  x0: number,
  y0: number,
  cell: number,
  box: { l: number; t: number; r: number; b: number },
  rng: Rng,
) {
  const x = x0 + box.l;
  const y = y0 + box.t;
  const w = cell - box.l - box.r;
  const h = cell - box.t - box.b;
  ctx.save();
  ctx.fillStyle = shade(g.color, -0.14);
  ctx.fillRect(x, y, w, h);
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const dark = shade(g.color, -0.34);
  const light = shade(g.color, 0.3);
  const at = () => ({ x: x0 + rng.next() * cell, y: y0 + rng.next() * cell });
  switch (g.texture) {
    case "speckle":
      for (let k = 0; k < 16; k++) {
        const p = at();
        ctx.fillStyle = k % 4 === 0 ? light : dark;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rng.int(1, 3), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "smooth":
      for (let k = 0; k < 3; k++) {
        const p = at();
        ctx.fillStyle = shade(g.color, -0.28);
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, cell * (0.15 + rng.next() * 0.15), cell * (0.1 + rng.next() * 0.1), rng.next() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let k = 0; k < 2; k++) {
        const p = at();
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, cell * 0.12, cell * 0.05, -0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "chips":
      for (let k = 0; k < 9; k++) {
        const p = at();
        const r = cell * (0.06 + rng.next() * 0.1);
        ctx.fillStyle = k % 3 === 0 ? light : dark;
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r, p.y + r * 0.7);
        ctx.lineTo(p.x - r * 0.8, p.y + r * 0.6);
        ctx.closePath();
        ctx.fill();
      }
      break;
    case "blocks":
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 2; k++) {
        const a = at();
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        for (let j = 0; j < 3; j++) ctx.lineTo(a.x + (rng.next() - 0.5) * cell * 0.7, a.y + (rng.next() - 0.5) * cell * 0.7);
        ctx.stroke();
      }
      for (let k = 0; k < 6; k++) {
        const p = at();
        ctx.fillStyle = k % 2 ? light : dark;
        ctx.fillRect(p.x, p.y, 2, 2);
      }
      break;
    case "boards": {
      ctx.strokeStyle = shade(g.color, -0.55);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0 + cell / 2);
      ctx.lineTo(x0 + cell, y0 + cell / 2);
      ctx.stroke();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1;
      for (let k = 0; k < 4; k++) {
        const gy = y0 + (k < 2 ? 0.12 + k * 0.14 : 0.62 + (k - 2) * 0.14) * cell;
        ctx.beginPath();
        ctx.moveTo(x0, gy);
        ctx.quadraticCurveTo(x0 + cell / 2, gy + (rng.next() - 0.5) * 5, x0 + cell, gy);
        ctx.stroke();
      }
      ctx.fillStyle = shade(g.color, -0.6);
      for (const [nx, ny] of [[0.12, 0.25], [0.88, 0.25], [0.12, 0.75], [0.88, 0.75]] as const) {
        ctx.beginPath();
        ctx.arc(x0 + nx * cell, y0 + ny * cell, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  ctx.restore();
}


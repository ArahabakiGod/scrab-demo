import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "client/public/art/flat/heaps"
ANCHORS = ROOT / "client/src/game/blocks/heapAnchors.json"
SHAPES = {"1x1": (1, 1), "2x1": (2, 1), "1x2": (1, 2), "2x2": (2, 2), "3x1": (3, 1), "1x3": (1, 3), "2x3": (2, 3), "3x2": (3, 2), "3x3": (3, 3)}


def arg(name: str, default: float) -> float:
    if name in sys.argv:
        return float(sys.argv[sys.argv.index(name) + 1])
    return default


EL = math.radians(arg("--elevation", 60))
YAW = math.radians(arg("--yaw", 15))
MARGIN = arg("--margin", 0.06)
INSIDE = {"sand", "clay", "limestone", "shell_grit"}


def proj(x: float, y: float) -> np.ndarray:
    return np.array([x * math.cos(YAW) - y * math.sin(YAW), (x * math.sin(YAW) + y * math.cos(YAW)) * math.sin(EL)])


BASIS = np.column_stack([proj(1, 0), proj(0, 1)])


def body(alpha: np.ndarray) -> np.ndarray:
    m = ndimage.binary_opening(alpha > 40, iterations=2)
    lab, n = ndimage.label(m)
    return lab == (1 + int(np.argmax(ndimage.sum(m, lab, range(1, n + 1)))))


def extents(alpha: np.ndarray, whole: bool = False) -> list:
    ys, xs = np.nonzero(alpha > 40 if whole else body(alpha))
    uv = np.column_stack([xs, ys]).astype(float) @ np.linalg.inv(BASIS).T
    return [round(float(uv[:, 0].min()), 3), round(float(uv[:, 0].max()), 3), round(float(uv[:, 1].max()), 3), round(float(uv[:, 1].min()), 3)]


def fit_all() -> None:
    out = {}
    for f in sorted(PUBLIC.glob("heap_*.webp")):
        inside = f.stem[len("heap_"):].rsplit("_", 2)[0] in INSIDE
        out[f.stem] = {"loose": extents(np.array(Image.open(f).convert("RGBA"))[:, :, 3], inside)}
        if inside:
            out[f.stem]["inside"] = True
    ANCHORS.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"мерки {len(out)} кучек -> {ANCHORS.relative_to(ROOT)}")


def debug(sheet: Path, material: str) -> None:
    data = json.loads(ANCHORS.read_text(encoding="utf-8"))
    C = 120
    tiles = []
    for f in sorted(PUBLIC.glob(f"heap_{material}_*.webp")):
        w, h = SHAPES[f.stem.split("_")[-2]]
        im = Image.open(f).convert("RGBA")
        u0, u1, v1, v0 = data[f.stem]["loose"]
        sx = sy = 1.0
        if data[f.stem].get("inside"):
            k = min((w - 2 * MARGIN) / (u1 - u0), (h - 2 * MARGIN) / (v1 - v0))
            if w > h:
                sx = max(1.0, (w - 2 * MARGIN) / (k * (u1 - u0)))
            if h > w:
                sy = max(1.0, (h - 2 * MARGIN) / (k * (v1 - v0)))
            pos = BASIS @ np.array([w / 2 - k * sx * (u0 + u1) / 2, h / 2 - k * sy * (v0 + v1) / 2]) * C
        else:
            k = (w - 2 * MARGIN) / (u1 - u0)
            pos = BASIS @ np.array([MARGIN - k * u0, h - MARGIN - k * v1]) * C
        L = BASIS @ np.diag([sx, sy]) @ np.linalg.inv(BASIS) * k * C
        corners = np.array([[0, 0], [im.width, 0], [im.width, im.height], [0, im.height]], float) @ L.T + pos
        foot = [proj(0, 0) * C, proj(w, 0) * C, proj(w, h) * C, proj(0, h) * C]
        allp = np.vstack([foot, corners])
        mn = allp.min(axis=0) - 20
        cs = tuple((allp.max(axis=0) - mn + 20).astype(int))
        can = Image.new("RGBA", cs, (110, 90, 70, 255))
        F = [tuple(q - mn) for q in foot]
        ImageDraw.Draw(can).polygon(F, fill=(200, 180, 140, 255))
        heap = Image.new("RGBA", cs, (0, 0, 0, 0))
        inv = np.linalg.inv(L)
        o = pos - mn
        coeffs = (inv[0, 0], inv[0, 1], -(inv[0] @ o), inv[1, 0], inv[1, 1], -(inv[1] @ o))
        heap.alpha_composite(im.transform(cs, Image.AFFINE, coeffs, Image.BICUBIC))
        bl, br, fr, fl = F
        clip = Image.new("L", cs, 0)
        ImageDraw.Draw(clip).polygon([fl, fr, br, (br[0], br[1] - cs[1]), (bl[0], bl[1] - cs[1]), bl], fill=255)
        heap.putalpha(Image.fromarray(np.minimum(np.array(heap.getchannel("A")), np.array(clip))))
        can.alpha_composite(heap)
        ImageDraw.Draw(can).line(F + [F[0]], fill=(0, 200, 255, 255), width=1)
        tiles.append(can)
    s = Image.new("RGB", (sum(t.width for t in tiles) + 10 * len(tiles), max(t.height for t in tiles)), (255, 255, 255))
    x = 0
    for t in tiles:
        s.paste(t, (x, 0))
        x += t.width + 10
    s.save(sheet)
    print(sheet)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fit":
        fit_all()
    elif cmd == "debug":
        debug(Path(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else "sand")
    else:
        print(__doc__)

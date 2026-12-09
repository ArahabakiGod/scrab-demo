import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "docs" / "art" / "raw" / "flat"
COLS = 3
CRACK_PAD = 0.03
HAZE = 24

for ground in sys.argv[1:]:
    src = RAW / "sheets" / f"crack_{ground}.png"
    im = Image.open(src).convert("RGBA")
    a = np.array(im)[:, :, 3] > HAZE
    rows = max(1, round(COLS * im.height / im.width))
    cw, ch = im.width / COLS, im.height / rows
    for r in range(rows):
        boxes = []
        for c in range(COLS):
            x0, y0 = int(c * cw), int(r * ch)
            ys, xs = np.nonzero(a[y0:int((r + 1) * ch), x0:int((c + 1) * cw)])
            if len(xs) < 200:
                boxes.append(None)
                continue
            boxes.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        have = [b for b in boxes if b]
        if not have:
            continue
        bx0 = min(b[0] for b in have)
        by0 = min(b[1] for b in have)
        bx1 = max(b[2] for b in have)
        by1 = max(b[3] for b in have)
        side = max(bx1 - bx0, by1 - by0) / (1 - 2 * CRACK_PAD)
        cx, cy = (bx0 + bx1) / 2, (by0 + by1) / 2
        for c in range(COLS):
            if not boxes[c]:
                continue
            ox, oy = c * cw, r * ch
            box = (round(ox + cx - side / 2), round(oy + cy - side / 2), round(ox + cx + side / 2), round(oy + cy + side / 2))
            crop = im.crop(box)
            arr = np.array(crop)
            gx = np.arange(box[0], box[2])
            gy = np.arange(box[1], box[3])
            outside = ((gx < ox) | (gx >= ox + cw))[None, :] | ((gy < oy) | (gy >= oy + ch))[:, None]
            arr[outside] = 0
            out = RAW / "effects" / f"crack_{ground}_{r + 1}_{c + 1}.png"
            out.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(arr, "RGBA").save(out)
            print(out.relative_to(ROOT), crop.size)

import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

WIN = 320
PAD = 4
MIN_AREA = 20000

src, out_dir, names = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3].split(",")
im = Image.open(src).convert("RGBA")
alpha = np.array(im)[:, :, 3] > 20
lab, n = ndi.label(alpha)
areas = ndi.sum(alpha, lab, range(1, n + 1))
big = [k for k in range(1, n + 1) if areas[k - 1] >= MIN_AREA]
if len(big) != len(names):
    sys.exit(f"на листе {len(big)} рамок, ожидалось {len(names)}")
dist = np.stack([ndi.distance_transform_edt(lab != k) for k in big])
owner = np.zeros(lab.shape, dtype=int)
owner[alpha] = (dist.argmin(axis=0) + 1)[alpha]
lab = owner
boxes = []
for i, k in enumerate(big, 1):
    ys, xs = np.nonzero(lab == i)
    boxes.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1, i))
boxes.sort(key=lambda b: (round((b[1] + b[3]) / 2 / (im.height / 2)), b[0]))

frames = []
for name, (x0, y0, x1, y1, k) in zip(names, boxes):
    mine = alpha & (lab == k)
    box = (max(0, x0 - PAD), max(0, y0 - PAD), min(im.width, x1 + PAD), min(im.height, y1 + PAD))
    crop = im.crop(box)
    m = mine[box[1] : box[3], box[0] : box[2]]
    arr = np.array(crop)
    arr[~m] = 0
    crop = Image.fromarray(arr)
    tl, _ = ndi.label(~m)
    c = tl[m.shape[0] // 2, m.shape[1] // 2]
    if c == 0:
        sys.exit(f"{name}: центр рамки закрашен, окна нет")
    wy, wx = np.nonzero(tl == c)
    win = (wx.min(), wy.min(), wx.max() + 1, wy.max() + 1)
    frames.append((name, crop, win))
    print(name, "рамка", crop.size, "окно", win[2] - win[0], "x", win[3] - win[1])

scaled = []
for name, crop, (wx0, wy0, wx1, wy1) in frames:
    sx, sy = WIN / (wx1 - wx0), WIN / (wy1 - wy0)
    big = crop.resize((round(crop.width * sx), round(crop.height * sy)), Image.LANCZOS)
    cx, cy = (wx0 + wx1) / 2 * sx, (wy0 + wy1) / 2 * sy
    scaled.append((name, big, cx, cy))
half = max(max(cx, big.width - cx, cy, big.height - cy) for _, big, cx, cy in scaled)
side = int(np.ceil(half)) * 2
out_dir.mkdir(parents=True, exist_ok=True)
for name, big, cx, cy in scaled:
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(big, (round(side / 2 - cx), round(side / 2 - cy)))
    canvas.save(out_dir / f"ui_profileframe_{name}.png")
print(f"общий холст {side}x{side}, окно {WIN} px (доля {WIN / side:.2f})")

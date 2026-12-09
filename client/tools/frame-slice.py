import sys
from pathlib import Path

import numpy as np
from PIL import Image

PAD = 6

src, out_dir, names = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3].split(",")
im = Image.open(src).convert("RGBA")
alpha = np.array(im)[:, :, 3] > 20
filled = alpha.any(axis=0)
segments, start = [], None
for x, on in enumerate(np.append(filled, False)):
    if on and start is None:
        start = x
    elif not on and start is not None:
        segments.append((start, x))
        start = None
while len(segments) > len(names):
    gaps = [segments[i + 1][0] - segments[i][1] for i in range(len(segments) - 1)]
    i = gaps.index(min(gaps))
    segments[i : i + 2] = [(segments[i][0], segments[i + 1][1])]
if len(segments) != len(names):
    sys.exit(f"на листе {len(segments)} спрайтов, ожидалось {len(names)}")
crops = []
for name, (x0, x1) in zip(names, segments):
    ys, _ = np.nonzero(alpha[:, x0:x1])
    box = (max(0, x0 - PAD), max(0, ys.min() - PAD), min(im.width, x1 + PAD), min(im.height, ys.max() + PAD + 1))
    crops.append(im.crop(box))
    print(name, crops[-1].size)
w, h = max(c.width for c in crops), max(c.height for c in crops)
out_dir.mkdir(parents=True, exist_ok=True)
for name, crop in zip(names, crops):
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    canvas.paste(crop, (w - crop.width, h - crop.height))
    canvas.save(out_dir / f"ui_levelframe_{name}.png")
print(f"общий холст {w}x{h}")

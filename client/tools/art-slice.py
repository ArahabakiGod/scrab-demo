import sys

import numpy as np
from PIL import Image
from scipy import ndimage

src, prefix = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
if len(sys.argv) > 3 and "x" in sys.argv[3]:
    cols, rows = (int(v) for v in sys.argv[3].split("x"))
    alpha = np.array(im)[:, :, 3] > 20
    k = 0
    for r in range(rows):
        for c in range(cols):
            x0, x1 = im.width * c // cols, im.width * (c + 1) // cols
            y0, y1 = im.height * r // rows, im.height * (r + 1) // rows
            ys, xs = np.nonzero(alpha[y0:y1, x0:x1])
            if len(xs) < 200:
                continue
            k += 1
            box = (max(0, x0 + xs.min() - 6), max(0, y0 + ys.min() - 6), min(im.width, x0 + xs.max() + 7), min(im.height, y0 + ys.max() + 7))
            crop = im.crop(box)
            crop.save(f"{prefix}_{k}.png")
            print(f"{prefix}_{k}.png", crop.size)
    sys.exit(0)
min_area = int(sys.argv[3]) if len(sys.argv) > 3 else 2000
mask = np.array(im)[:, :, 3] > 20
lab, _ = ndimage.label(mask, structure=np.ones((3, 3)))
found = []
for i, sl in enumerate(ndimage.find_objects(lab), 1):
    area = int((lab[sl] == i).sum())
    if area >= min_area:
        found.append((sl[0].start // (im.height // 3), sl[1].start, sl[0].start, sl[0].stop, sl[1].stop))
found.sort()
pad = 6
for k, (_, x0, y0, y1, x1) in enumerate(found, 1):
    crop = im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))
    crop.save(f"{prefix}_{k}.png")
    print(f"{prefix}_{k}.png", crop.size)

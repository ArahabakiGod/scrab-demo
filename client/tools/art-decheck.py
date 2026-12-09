import sys

import numpy as np
from PIL import Image
from scipy import ndimage

GREY_SAT = 10
GREY_LIGHT = 105
CHECK_TONES = (128, 195)
CHECK_SHARE = 0.2
EDGE_LIGHT = (45, 110)

src, dst = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert("RGBA")).astype(np.int16)
rgb = im[..., :3]
sat = rgb.max(-1) - rgb.min(-1)
light = rgb.mean(-1)
grey = (sat < GREY_SAT) & (light > GREY_LIGHT)
lab, _ = ndimage.label(grey)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
for i, sl in enumerate(ndimage.find_objects(lab), 1):
    if i in border or sl is None:
        continue
    part = lab[sl] == i
    area = part.sum()
    if area < 30:
        continue
    tones = light[sl][part]
    if all((np.abs(tones - t) <= 12).mean() >= CHECK_SHARE for t in CHECK_TONES):
        bg[sl] |= part
near = ndimage.binary_dilation(bg, iterations=2) & ~bg & (sat < GREY_SAT * 3)
alpha = im[..., 3].astype(np.float32)
alpha[bg] = 0
lo, hi = EDGE_LIGHT
fade = np.clip((hi - light) / (hi - lo), 0, 1)
alpha[near] = np.minimum(alpha[near], 255 * fade[near])
out = im.copy()
out[..., 3] = alpha.astype(np.int16)
Image.fromarray(out.astype(np.uint8), "RGBA").save(dst)
print(dst, "фон:", round(bg.mean() * 100, 1), "%")

import sys
from pathlib import Path

import numpy as np
from PIL import Image

CROP = 0.015
BAND = (0.06, 0.3)
FEATHER = 2

src, dst = sys.argv[1], sys.argv[2]
crop = float(sys.argv[3]) if len(sys.argv) > 3 else CROP
im = Image.open(src).convert("RGB")
c = round(min(im.size) * crop)
im = im.crop((c, c, im.width - c, im.height - c))
s = min(im.size)
im = im.resize((s, s), Image.LANCZOS)
A = np.asarray(im).astype(np.float32)
B = np.roll(np.roll(A, s // 2, axis=0), s // 2, axis=1)
diff = np.abs(A - B).sum(axis=2)


def seam(cost: np.ndarray) -> np.ndarray:
    h, w = cost.shape
    acc = cost.copy()
    back = np.zeros((h, w), dtype=np.int32)
    for y in range(1, h):
        prev = acc[y - 1]
        left = np.r_[np.inf, prev[:-1]]
        right = np.r_[prev[1:], np.inf]
        stack = np.vstack([left, prev, right])
        k = stack.argmin(axis=0)
        acc[y] += stack[k, np.arange(w)]
        back[y] = np.arange(w) + k - 1
    path = np.zeros(h, dtype=np.int32)
    path[-1] = int(acc[-1].argmin())
    for y in range(h - 1, 0, -1):
        path[y - 1] = back[y, path[y]]
    return path


lo, hi = int(s * BAND[0]), int(s * BAND[1])
mask = np.zeros((s, s), dtype=np.float32)
xs = np.arange(s)
left = seam(diff[:, lo:hi]) + lo
right = seam(diff[:, s - hi : s - lo]) + s - hi
top = seam(diff[lo:hi, :].T) + lo
bottom = seam(diff[s - hi : s - lo, :].T) + s - hi
for y in range(s):
    mask[y, xs < left[y]] = 1
    mask[y, xs > right[y]] = 1
for x in range(s):
    col = np.arange(s)
    mask[col < top[x], x] = 1
    mask[col > bottom[x], x] = 1
if FEATHER > 0:
    for _ in range(FEATHER):
        p = np.pad(mask, 1, mode="edge")
        mask = sum(p[dy : dy + s, dx : dx + s] for dy in range(3) for dx in range(3)) / 9
out = A * (1 - mask[..., None]) + B * mask[..., None]
Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(dst)
check = Path(dst).with_name(Path(dst).stem + "_check2x2.png")
o = Image.open(dst)
o2 = Image.new("RGB", (o.width * 2, o.height * 2))
for i in range(2):
    for j in range(2):
        o2.paste(o, (i * o.width, j * o.height))
o2.resize((800, 800)).save(check)
print(dst, o.size, "проверка:", check)

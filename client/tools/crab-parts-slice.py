import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

SRC = sys.argv[1]
OUT = sys.argv[2]
PAD = 6
MIN_AREA = 800

os.makedirs(OUT, exist_ok=True)


def greenish(rgb, mask):
    px = rgb[mask]
    return px[:, 1].mean() > px[:, 0].mean() + 10


for view in ("34", "front", "back"):
    im = Image.open(os.path.join(SRC, f"sheet_{view}.png")).convert("RGBA")
    a = np.asarray(im)
    alpha = a[..., 3] > 40
    lab, n = ndimage.label(ndimage.binary_dilation(alpha, iterations=2))
    lab = lab * alpha
    w = a.shape[1]
    parts = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sl is None:
            continue
        m = lab[sl] == i
        area = int(m.sum())
        if area < MIN_AREA:
            continue
        ys, xs = np.nonzero(m)
        cy = ys.mean() + sl[0].start
        cx = xs.mean() + sl[1].start
        parts.append(dict(id=i, sl=sl, area=area, cx=cx, cy=cy, green=greenish(a[sl][..., :3], m)))
    legs = [p for p in parts if p["cy"] > 500 and not p["green"]]
    rest = [p for p in parts if p not in legs]
    names = {}
    for p in rest:
        if p["green"]:
            names[id(p)] = "backpack"
    non = [p for p in rest if not p["green"]]
    shell = max((p for p in non if p["cy"] < 400 and w * 0.3 < p["cx"] < w * 0.7), key=lambda p: p["area"])
    names[id(shell)] = "shell"
    others = [p for p in non if p is not shell]
    eyes = sorted([p for p in others if p["cy"] < 260], key=lambda p: p["cx"])
    claws = sorted([p for p in others if p["cy"] >= 260], key=lambda p: p["cx"])
    for p, side in zip(eyes, ("l", "r")):
        names[id(p)] = f"eye_{side}"
    for p, side in zip(claws, ("l", "r")):
        names[id(p)] = f"claw_{side}"
    for side, group in (("l", [p for p in legs if p["cx"] < w / 2]), ("r", [p for p in legs if p["cx"] >= w / 2])):
        cols = sorted(group, key=lambda p: p["cx"])
        used = set()
        idx = 0
        for p in cols:
            if id(p) in used:
                continue
            mate = min((q for q in cols if id(q) not in used and q is not p and abs(q["cx"] - p["cx"]) < 140),
                       key=lambda q: abs(q["cx"] - p["cx"]), default=None)
            used.add(id(p))
            idx += 1
            if mate is not None:
                used.add(id(mate))
                top, bot = (p, mate) if p["cy"] < mate["cy"] else (mate, p)
                names[id(top)] = f"leg_{side}{idx}_upper"
                names[id(bot)] = f"leg_{side}{idx}_lower"
    for p in parts:
        name = names.get(id(p), f"unknown_{int(p['cx'])}_{int(p['cy'])}")
        sl = p["sl"]
        y0, y1 = max(0, sl[0].start - PAD), min(a.shape[0], sl[0].stop + PAD)
        x0, x1 = max(0, sl[1].start - PAD), min(a.shape[1], sl[1].stop + PAD)
        piece = a[y0:y1, x0:x1].copy()
        other = (lab[y0:y1, x0:x1] != p["id"]) & (lab[y0:y1, x0:x1] != 0)
        piece[other, 3] = 0
        Image.fromarray(piece).save(os.path.join(OUT, f"{view}_{name}.png"))
        print(view, name, p["area"], (x0, y0, x1 - x0, y1 - y0))

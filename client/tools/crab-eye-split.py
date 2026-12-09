import json
import sys

import cv2
import numpy as np
from scipy import ndimage

OUTLINE = 10
REACH = 7
OPEN = 4
DARK = 95
PUPIL_GROW = 3
GLINT_LUM = 150
GLINT_MAX_AREA = 1500
GLINT_GROW = 2

import os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TOOL = ROOT + "/client/tools/crab-rig/parts"
RAW = ROOT + "/docs/art/raw/flat/crab/parts/pieces"


def lum(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def crop_png(rgba, mask, pad=2):
    ys, xs = np.nonzero(mask)
    y0, y1, x0, x1 = max(0, ys.min() - pad), ys.max() + pad + 1, max(0, xs.min() - pad), xs.max() + pad + 1
    return rgba[y0:y1, x0:x1], (x0, y0)


def split(view, side):
    name = f"{view}_eye_{side}"
    im = cv2.cvtColor(cv2.imread(f"{RAW}/{name}.png", cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA)
    rgb = im[..., :3].astype(np.float32)
    alpha = im[..., 3] > 128
    L = lum(rgb)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (OUTLINE * 2 + 1, OUTLINE * 2 + 1))
    interior = cv2.erode(alpha.astype(np.uint8), k).astype(bool)
    dark = (L < DARK) & interior
    dark = ndimage.binary_opening(dark, structure=cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (OPEN * 2 + 1,) * 2).astype(bool))
    lab, n = ndimage.label(dark)
    sizes = ndimage.sum(dark, lab, range(1, n + 1))
    pupil = lab == (1 + int(np.argmax(sizes)))
    dark_all = (L < DARK) & alpha
    holes = ndimage.binary_fill_holes(dark_all) & ~dark_all
    lab_h, nh = ndimage.label(holes)
    glint = np.zeros_like(alpha)
    for i in range(1, nh + 1):
        m = lab_h == i
        if m.sum() < GLINT_MAX_AREA and L[m].mean() > 200:
            glint |= m
    pupil = pupil | cv2.dilate(glint.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=3).astype(bool)
    pupil = ndimage.binary_fill_holes(pupil)
    reach = cv2.erode(alpha.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (REACH * 2 + 1,) * 2)).astype(bool)
    pupil_cover = pupil | (cv2.dilate(pupil.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=2).astype(bool) & reach)
    glint_d = cv2.dilate(glint.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=GLINT_GROW).astype(bool)
    grown = cv2.dilate(pupil.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (PUPIL_GROW * 2 + 1,) * 2)).astype(bool) & interior

    near = cv2.dilate(pupil.astype(np.uint8), np.ones((15, 15), np.uint8)).astype(bool) & interior & ~grown & (L > 190)
    cream = np.median(rgb[near], axis=0) if near.sum() > 20 else np.array([250, 232, 208])

    base = im.copy()
    base[grown, :3] = cream.astype(np.uint8)
    base[grown, 3] = 255

    pr = np.ascontiguousarray(im[..., :3].copy())
    inpaint_mask = (glint_d & pupil).astype(np.uint8) * 255
    pr = cv2.inpaint(pr, inpaint_mask, 4, cv2.INPAINT_TELEA)
    core = pupil & ~cv2.dilate((~pupil).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    dark_col = np.median(pr[core], axis=0)
    soft = np.clip((200.0 - L) / (200.0 - DARK), 0, 1)
    a_p = np.where(grown, soft, 0)
    a_p = np.where(pupil_cover, 1.0, a_p)
    a_p = cv2.GaussianBlur(a_p.astype(np.float32), (0, 0), 0.8)
    a_p[~(grown | pupil_cover)] = 0
    pupil_rgb = np.where(pupil[..., None], pr, dark_col[None, None, :]).astype(np.uint8)
    pupil_rgba = np.dstack([pupil_rgb, (a_p * 255).astype(np.uint8)])

    g_soft = np.clip((L - 120.0) / 100.0, 0, 1)
    a_g = np.where(glint_d & pupil, g_soft, 0)
    a_g = np.where(glint, 1.0, a_g)
    a_g = cv2.GaussianBlur(a_g.astype(np.float32), (0, 0), 0.7)
    glint_rgba = np.dstack([np.full(a_g.shape + (3,), 255, np.uint8), (a_g * 255).astype(np.uint8)])

    out = {}
    base_png = f"{TOOL}/{view}/eye_{side}.png"
    cv2.imwrite(base_png, cv2.cvtColor(base, cv2.COLOR_RGBA2BGRA))
    for tag, rgba, mask in (("pupil", pupil_rgba, a_p > 0.02), ("glint", glint_rgba, a_g > 0.02)):
        crop, (x0, y0) = crop_png(rgba, mask)
        cv2.imwrite(f"{TOOL}/{view}/eye_{side}_{tag}.png", cv2.cvtColor(crop, cv2.COLOR_RGBA2BGRA))
        h, w = crop.shape[:2]
        out[tag] = dict(w=w, h=h, pivot=[w / 2, h / 2], at=[x0 + w / 2, y0 + h / 2])
    print(view, side, "зрачок", int(pupil.sum()), "блик", int(glint.sum()), "белок", cream.astype(int).tolist())
    return out


if __name__ == "__main__":
    for view in ("34", "front"):
        jp = f"{TOOL}/{view}/joints.json"
        joints = json.load(open(jp))
        for side in ("l", "r"):
            res = split(view, side)
            eye = joints[f"eye_{side}"]
            for tag in ("pupil", "glint"):
                joints[f"eye_{side}_{tag}"] = dict(res[tag], parent=f"eye_{side}")
        json.dump(joints, open(jp, "w"), indent=1)

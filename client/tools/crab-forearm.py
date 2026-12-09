import json
import os
import sys

import cv2
import numpy as np
from scipy import ndimage

import os as _os
R = _os.path.abspath(_os.path.join(_os.path.dirname(__file__), "..", "..")).replace("\\", "/") + "/"
RAW = R + "docs/art/raw/flat/crab/parts/"
TOOL = R + "client/tools/crab-rig/parts/34/"
ARCH = RAW + "claw_split_attempt/"
OUT = sys.argv[1] if len(sys.argv) > 1 else TOOL
SRC_FOREARM = RAW + "forearm/forearm_user_original.png"

DARK = 95
ORANGE_H = (3, 18)
ORANGE_S = 135
NUB_GROW = 4
SEAM_SOFT = 1.0
SEAM_BAND = 3
SS = 4
MAJOR_CHOICES = tuple(int(v) for v in os.environ.get("MAJORS", "70,76,82,88,94,100").split(","))
SHIFT = 24
CENTER = {"claw_r": (138.68, 41.62), "claw_l": (150.0, 45.0)}
HEEL = {"claw_r": (136.58, 16.38), "claw_l": (135.9385, 16.9377)}


def lum(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def ellipse_mask(shape, e, grow=0.0):
    m = np.zeros(shape, np.uint8)
    cv2.ellipse(m, ((e["cx"], e["cy"]), (e["w"] + 2 * grow, e["h"] + 2 * grow), e["angle"]), 1, -1)
    return m.astype(bool)


def kern(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(r) * 2 + 1,) * 2)


def crab_outline(path):
    im = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    A = im[..., 3] > 128
    L = lum(im[..., :3].astype(np.float32)[..., ::-1])
    D = (L < 95) & A
    color_bgr = np.median(im[..., :3][D], axis=0)
    dist = cv2.distanceTransform(A.astype(np.uint8), cv2.DIST_L2, 3)
    return color_bgr, float(np.percentile(dist[D & (dist < 30)], 92))


def typical_outline(img_bgra, dark_thr=95, near=24):
    A = img_bgra[..., 3] > 128
    L = lum(img_bgra[..., :3].astype(np.float32)[..., ::-1])
    D = (L < dark_thr) & A
    dist = cv2.distanceTransform(A.astype(np.uint8), cv2.DIST_L2, 3)
    return 2 * float(np.median(dist[D & (dist < near)]))


def fit_forearm(src, major_target, outline_px, outline_color):
    alpha = src[..., 3].astype(np.float32) / 255.0
    S = alpha > 0.5
    cnts, _ = cv2.findContours(S.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    (cx, cy), (ma, mb), ang = cv2.fitEllipse(max(cnts, key=cv2.contourArea))
    scale = major_target / max(ma, mb)
    bgr = src[..., :3].copy()
    L = lum(bgr.astype(np.float32)[..., ::-1])
    dark = (L < 70) & S
    fill_med = np.median(bgr[S & ~dark], axis=0)
    work = bgr.copy()
    work[~S] = fill_med
    work = cv2.inpaint(work, cv2.dilate(dark.astype(np.uint8) * 255, np.ones((5, 5), np.uint8)), 4, cv2.INPAINT_TELEA)
    k = scale * SS
    size = (int(round(src.shape[1] * k)), int(round(src.shape[0] * k)))
    F = cv2.resize(work, size, interpolation=cv2.INTER_CUBIC)
    St = cv2.resize(alpha, size, interpolation=cv2.INTER_CUBIC) > 0.5
    dist = cv2.distanceTransform(St.astype(np.uint8), cv2.DIST_L2, 3)
    rgb = F.astype(np.float32)
    rgb[St & (dist <= outline_px * SS)] = outline_color
    a4 = St.astype(np.float32)
    dsize = (int(round(src.shape[1] * scale)), int(round(src.shape[0] * scale)))
    prem = cv2.resize(rgb * a4[..., None], dsize, interpolation=cv2.INTER_AREA)
    ad = cv2.resize(a4, dsize, interpolation=cv2.INTER_AREA)
    rgbd = np.where(ad[..., None] > 1e-3, prem / np.maximum(ad[..., None], 1e-3), 0)
    out = np.dstack([np.clip(rgbd, 0, 255).astype(np.uint8), np.clip(ad * 255, 0, 255).astype(np.uint8)])
    ys, xs = np.nonzero(out[..., 3] > 5)
    return out[max(0, ys.min() - 2):ys.max() + 3, max(0, xs.min() - 2):xs.max() + 3]


def remove_nub(piece_bgra, e):
    im = cv2.cvtColor(piece_bgra, cv2.COLOR_BGRA2RGBA)
    h, w = im.shape[:2]
    rgb = im[..., :3].astype(np.float32)
    alpha_o = im[..., 3].astype(np.float32) / 255.0
    A = alpha_o > 0.5
    vis = alpha_o > 0.02
    L = lum(rgb)
    D = (L < DARK) & A
    dist = cv2.distanceTransform(A.astype(np.uint8), cv2.DIST_L2, 3)
    To = float(np.percentile(dist[D & (dist < 30)], 92))
    hsv = cv2.cvtColor(im[..., :3], cv2.COLOR_RGB2HSV)
    O = (hsv[..., 0] >= ORANGE_H[0]) & (hsv[..., 0] <= ORANGE_H[1]) & (hsv[..., 1] >= ORANGE_S) & (hsv[..., 2] > 140) & A
    lab, n = ndimage.label(O)
    core = lab == (1 + int(np.argmax(ndimage.sum(O, lab, range(1, n + 1)))))
    core = cv2.morphologyEx(core.astype(np.uint8), cv2.MORPH_CLOSE, kern(15)).astype(bool)
    palm = cv2.dilate(core.astype(np.uint8), kern(To + 2)).astype(bool) & A
    nub_zone = ellipse_mask((h, w), e, grow=To + NUB_GROW)
    nub_vis = nub_zone & A & ~palm
    lab_n, _ = ndimage.label(nub_vis)
    cy, cx = int(e["cy"]), int(e["cx"])
    if lab_n[cy, cx] == 0:
        sizes = ndimage.sum(nub_vis, lab_n, range(1, lab_n.max() + 1))
        nub_vis = lab_n == (1 + int(np.argmax(sizes)))
    else:
        nub_vis = lab_n == lab_n[cy, cx]
    peach_left = nub_zone & A & ~core & ~D & (hsv[..., 1] < ORANGE_S) & (L > 120)
    peach_left = cv2.dilate(peach_left.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & A & ~D
    hand_m = A & ~nub_vis & ~peach_left
    lab_h, nh = ndimage.label(hand_m)
    if nh > 1:
        hand_m = lab_h == (1 + int(np.argmax(ndimage.sum(hand_m, lab_h, range(1, nh + 1)))))
    nub_near = cv2.dilate(nub_zone.astype(np.uint8), np.ones((31, 31), np.uint8)).astype(bool)
    opened = cv2.morphologyEx(hand_m.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))).astype(bool)
    removed = hand_m & ~opened & nub_near
    hand_m = np.where(nub_near, opened, hand_m)
    gone = nub_vis | removed | peach_left
    fringe = vis & ~A
    d_hand = cv2.distanceTransform((~hand_m).astype(np.uint8), cv2.DIST_L2, 3)
    d_gone = cv2.distanceTransform((~gone).astype(np.uint8), cv2.DIST_L2, 3)
    hand_full = hand_m | (fringe & (d_hand <= d_gone) & (d_hand < 4) & ~nub_near)
    seam = cv2.dilate(gone.astype(np.uint8), kern(SEAM_BAND)).astype(bool)
    soft = cv2.GaussianBlur(hand_full.astype(np.float32), (0, 0), SEAM_SOFT)
    alpha = alpha_o * np.where(seam, soft * hand_full, hand_full.astype(np.float32))
    m = alpha > 0.5
    op = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, kern(5)).astype(bool)
    cut = m & ~op & nub_near
    alpha[cv2.dilate(cut.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & nub_near & (alpha < 0.999)] = 0
    alpha[cut] = 0
    out = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), np.clip(alpha * 255, 0, 255).astype(np.uint8)])
    return cv2.cvtColor(out, cv2.COLOR_RGBA2BGRA), To, gone & ~hand_m, hand_full


def best_place(fa, target, hand_cover, center):
    fh, fw = fa.shape[:2]
    h, w = target.shape
    fsil = fa[..., 3] > 128
    best = (-1, 0, 0)
    for dy in range(-SHIFT, SHIFT + 1, 2):
        for dx in range(-SHIFT, SHIFT + 1, 2):
            ox, oy = int(round(center[0] - fw / 2)) + dx, int(round(center[1] - fh / 2)) + dy
            m = np.zeros((h, w), bool)
            x0, y0, x1, y1 = max(ox, 0), max(oy, 0), min(ox + fw, w), min(oy + fh, h)
            if x1 <= x0 or y1 <= y0:
                continue
            m[y0:y1, x0:x1] = fsil[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
            vis = m & ~hand_cover
            inter = (vis & target).sum()
            union = (vis | target).sum()
            iou = inter / max(1, union)
            if iou > best[0]:
                best = (iou, ox, oy)
    return best


ann = json.load(open(ARCH + "claw_split_34.json", encoding="utf-8"))
user_src = cv2.imread(SRC_FOREARM, cv2.IMREAD_UNCHANGED)
col_r, th_r = crab_outline(RAW + "pieces/34_claw_r.png")
col_l, th_l = crab_outline(RAW + "pieces/34_claw_l.png")
OUTLINE_COLOR = np.mean([col_r, col_l], axis=0)
OUTLINE_PX = (th_r + th_l) / 2
TARGET_THICK = float(np.mean([typical_outline(cv2.imread(RAW + f"pieces/34_{n}.png", cv2.IMREAD_UNCHANGED)) for n in ("claw_r", "claw_l")]))
print("целевая типичная толщина контура (как у клешней):", round(TARGET_THICK, 2))
joints = json.load(open(RAW + "joints_before_forearm_34.json", encoding="utf-8"))
os.makedirs(OUT, exist_ok=True)
for name in ("claw_r", "claw_l"):
    piece = cv2.imread(RAW + f"pieces/34_{name}.png", cv2.IMREAD_UNCHANGED)
    hand, To, target, hand_cover = remove_nub(piece, ann[name]["ellipse"])
    best = None
    for major in MAJOR_CHOICES:
        px = OUTLINE_PX
        fa = fit_forearm(user_src, major, px, OUTLINE_COLOR)
        for _ in range(3):
            px *= TARGET_THICK / typical_outline(fa)
            fa = fit_forearm(user_src, major, px, OUTLINE_COLOR)
        if name == "claw_l":
            fa = cv2.flip(fa, 1)
        iou, ox, oy = best_place(fa, target, hand_cover, CENTER[name])
        print(name, "размер", major, "IoU", round(iou, 3), "origin", (ox, oy))
        if best is None or iou > best[0]:
            best = (iou, major, fa, ox, oy)
    iou, major, fa, ox, oy = best
    fh, fw = fa.shape[:2]
    cv2.imwrite(OUT + f"{name}.png", hand)
    cv2.imwrite(OUT + f"{name}_arm.png", fa)
    h_, w_ = piece.shape[:2]
    heel = HEEL[name]
    elbow = [ox + fw / 2, oy + fh / 2]
    joints[name] = dict(w=w_, h=h_, pivot=elbow, anchor=elbow, parent=f"{name}_arm")
    joints[f"{name}_arm"] = dict(w=fw, h=fh, pivot=[heel[0] - ox, heel[1] - oy], anchor=list(heel), origin=[ox, oy], parent=None)
    print(name, "выбрано: размер", major, "IoU", round(iou, 3), "предплечье", fw, "x", fh, "origin", (ox, oy))
json.dump(joints, open(OUT + "joints.json", "w", encoding="utf-8"), indent=1)

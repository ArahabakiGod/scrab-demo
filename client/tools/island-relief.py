import sys
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

src, out = sys.argv[1], sys.argv[2]
SEED = 7
COAST_WARP = (24, 5)
BORDER_WARP = 22
HEIGHT = {
    "volcano": 0.32, "cliffs": 0.3, "lake": 0.27, "ruins": 0.2, "jungle": 0.18, "rocky_shore": 0.13,
    "lighthouse": 0.15, "town": 0.08, "beach": 0.03, "stone_reef": 0.03, "wreck": 0.03, "coral_reef": 0.015,
}
BLEND = {"cliffs": 9, "lake": 9, "volcano": 8}
CONE = {"peak": 0.62, "radius": 230, "crater": 26, "shape": 1.0}
RIM = {"height": 0.09, "width": 22, "cover": 0.55}
RIVER_LEVEL = (0.12, 0.03)
REGIONS = {
    "volcano": (255, 25, 0), "stone_reef": (144, 0, 13), "ruins": (0, 33, 255), "town": (255, 184, 114),
    "cliffs": (79, 79, 79), "rocky_shore": (104, 34, 0), "beach": (255, 243, 33), "coral_reef": (255, 43, 247),
    "jungle": (12, 255, 0), "water": (0, 229, 255), "lighthouse": (255, 84, 0), "wreck": (144, 0, 255),
}
COLOR = {
    "volcano": (120, 92, 80), "cliffs": (150, 145, 138), "lake": (90, 190, 205), "ruins": (176, 160, 130),
    "jungle": (86, 150, 70), "rocky_shore": (190, 178, 160), "lighthouse": (160, 170, 120), "town": (214, 170, 130),
    "beach": (236, 214, 150), "stone_reef": (120, 110, 105), "wreck": (140, 110, 90), "coral_reef": (232, 140, 150),
}

rng = np.random.default_rng(SEED)
rgba = np.array(Image.open(src).convert("RGBA")).astype(int)
H, W = rgba.shape[:2]
rgb = rgba[..., :3]


def fbm(scale, octaves=4):
    acc = np.zeros((H, W), np.float32)
    amp, total, s = 1.0, 0.0, scale
    for _ in range(octaves):
        gw, gh = max(2, int(W / s) + 2), max(2, int(H / s) + 2)
        g = rng.uniform(-1, 1, (gh, gw)).astype(np.float32)
        acc += amp * cv2.resize(g, (W, H), interpolation=cv2.INTER_CUBIC)
        total += amp
        amp *= 0.5
        s /= 2
    return acc / total


labels = np.full((H, W), -1, np.int32)
names = list(REGIONS)
for i, (rid, c) in enumerate(REGIONS.items()):
    labels[np.abs(rgb - np.array(c)).sum(axis=2) < 40] = i
land0 = rgba[..., 3] > 10
_, (iy, ix) = ndi.distance_transform_edt(labels < 0, return_indices=True)
labels = labels[iy, ix]

sdf = ndi.distance_transform_edt(land0) - ndi.distance_transform_edt(~land0)
raw = ((sdf + fbm(110) * COAST_WARP[0] + fbm(34) * COAST_WARP[1]) > 0).astype(np.float32)
land = cv2.GaussianBlur(raw, (0, 0), 3) > 0.5
lab, n = ndi.label(land)
sizes = ndi.sum(land, lab, range(1, n + 1))
land = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= 300])
land = ndi.binary_fill_holes(land)

dx, dy = fbm(70) * BORDER_WARP, fbm(70) * BORDER_WARP
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
warped = cv2.remap(labels.astype(np.float32), xx + dx, yy + dy, cv2.INTER_NEAREST).astype(np.int32)
water = warped == names.index("water")
core = ndi.distance_transform_edt(water) > 22
lc, nc = ndi.label(core)
if nc > 1:
    core = lc == (1 + int(np.argmax(ndi.sum(core, lc, range(1, nc + 1)))))
lake = ndi.binary_dilation(core, iterations=24) & water
river = water & ~lake
river = (cv2.GaussianBlur(river.astype(np.float32), (0, 0), 4) > 0.5) & ~lake
reg = warped.copy()
reg[water] = -1
_, (iy, ix) = ndi.distance_transform_edt(reg < 0, return_indices=True)
reg = reg[iy, ix]
region_names = [n if n != "water" else "lake" for n in names]
reg[lake] = names.index("water")

num = np.zeros((H, W), np.float32)
den = np.zeros((H, W), np.float32)
for i, rid in enumerate(region_names):
    m = (reg == i).astype(np.float32)
    if m.sum() == 0:
        continue
    s = BLEND.get(rid, 32)
    w = cv2.GaussianBlur(m, (0, 0), s)
    num += w * HEIGHT[rid]
    den += w
h = num / np.maximum(den, 1e-6)
vm = reg == names.index("volcano")
vdist = ndi.distance_transform_edt(vm)
vy, vx = np.unravel_index(np.argmax(vdist), vdist.shape)
d = np.hypot(xx - vx, yy - vy)
vreg = cv2.GaussianBlur(vm.astype(np.float32), (0, 0), 10)
h += CONE["peak"] * np.clip(1 - d / CONE["radius"], 0, 1) ** CONE["shape"] * vreg
crater = d < CONE["crater"]
h -= 0.16 * np.clip(1 - d / CONE["crater"], 0, 1) ** 0.6
dl = ndi.distance_transform_edt(~lake)
patch = np.clip((fbm(55) + (RIM["cover"] - 0.5) * 1.2) * 2.2, 0, 1)
wid = RIM["width"] * (0.6 + 0.8 * np.clip(fbm(40) * 0.5 + 0.5, 0, 1))
ring = np.exp(-((dl - wid * 0.6) / (wid * 0.5)) ** 2) * (dl > 0)
h += RIM["height"] * ring * patch * (0.7 + 0.6 * np.clip(fbm(16) * 0.5 + 0.5, 0, 1))
h += ring * patch * fbm(10) * 0.025
shore = np.clip(1 - dl / 40, 0, 1) * (dl > 0) * (1 - patch) ** 1.5
h = h * (1 - shore) + (HEIGHT["lake"] + 0.005) * shore
h += fbm(60) * 0.03 + fbm(18) * 0.005
rocky = np.isin(reg, [names.index(r) for r in ("cliffs", "rocky_shore", "lighthouse", "volcano", "stone_reef")])
h += rocky * fbm(30) * 0.014
riv = ndi.binary_dilation(river, iterations=3)
ry = np.nonzero(riv)
far = ndi.distance_transform_edt(~lake)[ry]
t = far / max(far.max(), 1)
h[ry] = RIVER_LEVEL[0] + (RIVER_LEVEL[1] - RIVER_LEVEL[0]) * t
near = ndi.distance_transform_edt(~riv)
bank = np.clip(near / 34, 0, 1)
soft = ~np.isin(reg, [names.index("cliffs")])
h = np.where(soft & ~riv & (near < 34), h * bank + np.minimum(h, RIVER_LEVEL[0]) * (1 - bank), h)
band = (near < 40) & ~riv & ~lake
h = np.where(band, cv2.GaussianBlur(h, (0, 0), 5), h)
h = np.where(lake, HEIGHT["lake"], h)
coast = ndi.distance_transform_edt(land)
h *= np.clip(coast / 36, 0, 1) ** 0.7
h = np.clip(h, 0, 1) * land
parts, np_ = ndi.label(land)
main = 1 + int(np.argmax(ndi.sum(land, parts, range(1, np_ + 1))))
reef = land & (parts != main)
h[reef] = 0

def save(arr, name):
    Image.fromarray(arr).save(f"{out}/{name}.png")

sil = np.zeros((H, W, 4), np.uint8)
sil[land] = (60, 60, 60, 255)
save(sil, "silhouette")
g = (h / h.max() * 255).astype(np.uint8)
gray = np.dstack([g, g, g, (land * 255).astype(np.uint8)])
save(gray, "height")

hz = cv2.GaussianBlur(h, (0, 0), 2.5) * 300
gy, gx = np.gradient(hz)
light = np.array([-1.0, -1.0, 1.6])
light /= np.linalg.norm(light)
nrm = np.dstack([-gx, -gy, np.ones_like(gx)])
nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
shade = np.clip((nrm @ light) * 1.15, 0.35, 1.25)
col = np.zeros((H, W, 3), np.float32)
for i, rid in enumerate(region_names):
    col[reg == i] = COLOR[rid]
col = cv2.GaussianBlur(col, (0, 0), 3)
col *= shade[..., None]
waterc = np.array([90, 190, 210], np.float32)
col[lake | river] = waterc * np.clip(shade[lake | river, None], 0.9, 1.1)
step = 0.06
band = np.floor(h / step)
edge = (band != np.roll(band, 1, 0)) | (band != np.roll(band, 1, 1))
col[edge & land & ~(lake | river)] *= 0.8
col[crater] = (235, 110, 50)
sea = np.array([38, 120, 150], np.float32)
img = np.where(land[..., None], col, sea)
img[reef] = img[reef] * 0.55 + np.array([110, 200, 210]) * 0.45
shallow = (ndi.distance_transform_edt(~land) < 22) & ~land
img[shallow] = sea * 0.6 + np.array([140, 220, 220]) * 0.4
save(np.clip(img, 0, 255).astype(np.uint8), "relief")
land_rgba = np.dstack([np.clip(img, 0, 255), (land * 255 * np.where(reef, 0.55, 1.0))]).astype(np.uint8)
save(land_rgba, "relief_land")
print("volcano_peak", round(vx / W, 3), round(vy / H, 3))

TILT, LIFT = 0.82, 260
OH = int(H * TILT) + LIFT + 20
ob = np.zeros((OH, W, 3), np.float32)
ob[:] = sea
zbuf = np.full((OH, W), -1e9, np.float32)
ys = (np.arange(H) * TILT)[:, None] + LIFT - h * LIFT
for y in range(H):
    row_y = ys[y]
    top = np.clip(row_y.astype(int), 0, OH - 1)
    base = int(y * TILT) + LIFT
    for x in np.nonzero(land[y] & ~reef[y])[0]:
        t = top[x]
        side = img[y, x] * 0.78
        ob[t:base + 1, x] = side
        ob[t, x] = img[y, x]
    ob[int(y * TILT) + LIFT, reef[y]] = img[y, reef[y]]
save(np.clip(ob, 0, 255).astype(np.uint8), "oblique")
print("ok", H, W, "lake", int(lake.sum()), "river", int(river.sum()))

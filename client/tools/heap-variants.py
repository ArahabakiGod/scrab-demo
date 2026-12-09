import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHEETS = ROOT / "docs/art/raw/flat/sheets"
RAW = ROOT / "docs/art/raw/flat"
LAYOUT = {"s1": ["1x1", "1x2"], "s2": ["2x1", "2x2"], "s3": ["3x1", "1x3"], "s4": ["3x3"], "s5": ["2x3", "3x2"]}
COLS = 3


JOIN = 14


def cut(sheet: Path, rows: list[str], material: str) -> None:
    from scipy import ndimage

    im = Image.open(sheet).convert("RGBA")
    rgba = np.array(im)
    alpha = rgba[:, :, 3] > 20
    lab, n = ndimage.label(ndimage.binary_dilation(alpha, iterations=JOIN))
    lab = lab * alpha
    cell_of = {}
    for k in range(1, n + 1):
        ys, xs = np.nonzero(lab == k)
        if len(xs) < 30:
            continue
        c = min(COLS - 1, int(xs.mean() * COLS / im.width))
        r = min(len(rows) - 1, int(ys.mean() * len(rows) / im.height))
        cell_of.setdefault((r, c), []).append(k)
    for r, shape in enumerate(rows):
        for c in range(COLS):
            ks = cell_of.get((r, c), [])
            if not ks:
                print(f"{sheet.name}: пустая ячейка {shape} {c + 1}")
                continue
            sizes = sorted(((lab == k).sum() for k in ks), reverse=True)
            if len(sizes) > 1 and sizes[1] > sizes[0] * 0.15:
                print(f"{sheet.name}: {shape} {c + 1} — несколько крупных кусков, проверь")
            mask = np.isin(lab, ks)
            ys, xs = np.nonzero(mask)
            out_px = rgba.copy()
            out_px[:, :, 3] = np.where(mask, rgba[:, :, 3], 0)
            box = (max(0, xs.min() - 4), max(0, ys.min() - 4), min(im.width, xs.max() + 5), min(im.height, ys.max() + 5))
            out = RAW / "heaps" / f"heap_{material}_{shape}_{c + 1}.png"
            out.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(out_px).crop(box).save(out)
            print(out.name)


if __name__ == "__main__":
    for material in sys.argv[1:]:
        for key, rows in LAYOUT.items():
            sheet = SHEETS / f"hv_{material}_{key}.png"
            if sheet.exists():
                cut(sheet, rows, material)
            else:
                print(f"нет листа {sheet.name}")

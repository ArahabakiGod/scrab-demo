from art_layout import folder, sources

import fnmatch
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "docs" / "art" / "raw"
OUT = ROOT / "client" / "public" / "art"

CRAB_WIDTH = 420
ITEM_SIDE = 256
HEAP_SIDE = 384
MERCHANT_SIDE = 512
GROUND_SIZE = 256
WORKSHOP_BG_HEIGHT = 800
HOME_HEIGHT = 1080
PAPER_WIDTH = 900
SCROLL_WIDTH = 600
PLANK_WIDTH = 760
SHOP_WALL_SIDE = 768
SHOP_CARD_SIDE = 640
SHOP_TRIM_WIDTH = 900
SHOP_CORNER_SIDE = 384
PROFILEFRAME_SIDE = 384
PROFILEBG_SIZE = (600, 400)
PROFILEBG_QUALITY = 86
LEVELFRAME_HEIGHT = 320
PAPER_MARK_SIDE = 192
PAPER_QUALITY = 82
PAPER_STROKE_WIDTH = 720
STROKE_DARK = 70
STROKE_LIGHT = 200
STROKE_MIN = 0.35
PALETTE_SIDE = 256
PALETTE_TONES = 1000
PALETTE_BOX = 5
PALETTE_SAME = 40
PALETTE_SKIP = 40
PALETTE_TABLE = ROOT / "api" / "src" / "palettes.json"
AMB_SIDE = 128
FLAG_POLE_HEIGHT = 768
MAP_CLOUD_SIDE = 512
AMB_SIDES = {"amb_pier_": 384, "amb_pool_": 288, "amb_ripple_": 192, "amb_splash": 192, "amb_surf_": 640, "amb_breaker_": 640, "amb_glint_": 160}
AMB_SOLID = 240
AMB_HAZE = 12
CRACK_SIDE = 256
FLAME_HEIGHT = 128
ANIM_SIDE = 256
HEAPTEX_SIDE = 512
UI_FLAT_SIDE = 160
WEBP_SPRITE_QUALITY = 92
WEBP_TEXTURE_QUALITY = 90
WEBP_METHOD = 6


def save_webp(im: Image.Image, dst: Path, quality: int | None = None) -> Path:
    dst = dst.with_suffix(".webp")
    dst.parent.mkdir(parents=True, exist_ok=True)
    opaque = im.mode == "RGB" or (im.mode == "RGBA" and im.getchannel("A").getextrema()[0] == 255)
    if quality is None:
        quality = WEBP_TEXTURE_QUALITY if opaque else WEBP_SPRITE_QUALITY
    im.save(dst, "WEBP", quality=quality, alpha_quality=100, method=WEBP_METHOD)
    old = dst.with_suffix(".png")
    if old.exists():
        old.unlink()
    return dst


def trim(im: Image.Image) -> Image.Image:
    alpha = im.getchannel("A").point(lambda a: 255 if a > 8 else 0)
    box = alpha.getbbox()
    if not box:
        return im
    l, t, r, b = box
    return im.crop((max(0, l - 2), max(0, t - 2), min(im.width, r + 2), min(im.height, b + 2)))


def fit(im: Image.Image, width: int | None = None, side: int | None = None, resample=Image.LANCZOS) -> Image.Image:
    if width is not None:
        k = width / im.width
    else:
        k = side / max(im.size)
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), resample)


def palette_tones(im: Image.Image) -> list[str]:
    px = np.asarray(im.convert("RGBA").resize((PALETTE_SIDE, PALETTE_SIDE), Image.LANCZOS), dtype=float)
    g = 1.324717957244746
    half = PALETTE_BOX // 2
    out = []
    for tone in range(PALETTE_TONES):
        hex_ = "#000000"
        for k in range(PALETTE_SKIP + 1):
            t = (tone + k * 7919) % PALETTE_TONES
            cx = int(((0.5 + t / g) % 1) * PALETTE_SIDE)
            cy = int(((0.5 + t / (g * g)) % 1) * PALETTE_SIDE)
            box = px[max(0, cy - half) : cy + half + 1, max(0, cx - half) : cx + half + 1].reshape(-1, 4)
            box = box[box[:, 3] >= 128][:, :3]
            if len(box):
                near = np.linalg.norm(box[:, None] - box[None], axis=2) < PALETTE_SAME
                core = box[near[near.sum(axis=1).argmax()]]
                hex_ = "#" + "".join(f"{round(v):02x}" for v in core.mean(axis=0))
                break
        out.append(hex_)
    return out


def write_palette(name: str, src: Path) -> str:
    import json
    table = json.loads(PALETTE_TABLE.read_text(encoding="utf-8")) if PALETTE_TABLE.exists() else {}
    table[name] = palette_tones(Image.open(src))
    table = dict(sorted(table.items()))
    PALETTE_TABLE.write_text(json.dumps(table, separators=(",", ":")) + chr(10), encoding="utf-8")
    return f"{len(table[name])} тонов -> {PALETTE_TABLE.relative_to(ROOT)}"


def process(style: str, name: str, src: Path, dst: Path) -> str:
    resample = Image.LANCZOS
    if style == "palette":
        return write_palette(name, src)
    im = Image.open(src)
    if name == "workshop_wall":
        im = fit(im.convert("RGB"), side=1600, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=86, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("trade_bag_"):
        im = im.convert("RGBA").resize((750, 1000), Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=88, method=6)
        split = 320
        for suffix, part in (("roll", im.crop((0, 0, 750, split + 1))), ("body", im.crop((0, split, 750, 1000)))):
            part.save(dst.with_stem(f"{name}_{suffix}"), "WEBP", quality=88, method=6)
        return f"сумка: {im.width}x{im.height}, рулон и подкладка отдельно"
    elif name.startswith("portrait_") or name == "craft_shelf":
        im = im.convert("RGBA")
        if not name.startswith("trade_bag_"):
            im = trim(im)
        im = fit(im, side=384 if name.startswith("portrait_") else 1000, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=88, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name in ("crab", "crab_sleep"):
        im = fit(trim(im.convert("RGBA")), width=CRAB_WIDTH, resample=resample)
    elif name.startswith("ambient_"):
        im = fit(im.convert("RGBA"), side=1536, resample=resample)
    elif name in {"prop_gull", "prop_gull_down", "prop_campfire", "prop_campfire_b"}:
        im = fit(im.convert("RGBA"), side=384, resample=resample)
    elif name.startswith(("merchant_", "npc_")):
        im = fit(trim(im.convert("RGBA")), side=MERCHANT_SIDE, resample=resample)
    elif name == "prop_flag_pole" or name.startswith("prop_flag_rag_"):
        im = im.convert("RGBA")
        raw_pole = Image.open(src.with_name("prop_flag_pole.png")).height
        k = FLAG_POLE_HEIGHT / raw_pole
        im = fit(im, width=max(2, round(im.width * k)), resample=resample)
    elif name.startswith("prop_"):
        im = fit(trim(im.convert("RGBA")), side=384, resample=resample)
    elif name.startswith("heap_"):
        im = fit(trim(im.convert("RGBA")), side=HEAP_SIDE, resample=resample)
    elif name.startswith("item_") and name.endswith("_anim"):
        im = im.convert("RGBA")
        plain = src.with_name(name[: -len("_anim")] + src.suffix)
        if plain.exists() and Image.open(plain).size == im.size:
            l, t, r, b = Image.open(plain).convert("RGBA").getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
            im = im.crop((max(0, l - 2), max(0, t - 2), min(im.width, r + 2), min(im.height, b + 2)))
        else:
            im = trim(im)
        im = fit(im, side=ITEM_SIDE, resample=resample)
    elif name.startswith("item_"):
        im = fit(trim(im.convert("RGBA")), side=ITEM_SIDE, resample=resample)
    elif name.startswith("map_cloud_"):
        im = im.convert("RGBA")
        im.putalpha(im.getchannel("A").point(lambda a: 255 if a >= AMB_SOLID else 0 if a < AMB_HAZE else a))
        im = fit(trim(im), side=MAP_CLOUD_SIDE, resample=resample)
    elif name.startswith("fx_flame_"):
        im = im.convert("RGBA")
        im.putalpha(im.getchannel("A").point(lambda a: 255 if a >= AMB_SOLID else 0 if a < AMB_HAZE else a))
        im = im.resize((round(im.width * FLAME_HEIGHT / im.height), FLAME_HEIGHT), resample)
    elif name.startswith("anim_"):
        im = im.convert("RGBA")
        im.putalpha(im.getchannel("A").point(lambda a: 255 if a >= AMB_SOLID else 0 if a < AMB_HAZE else a))
        im = fit(im, side=ANIM_SIDE, resample=resample)
    elif name.startswith(("amb_", "debris_", "fx_")):
        im = im.convert("RGBA")
        im.putalpha(im.getchannel("A").point(lambda a: 255 if a >= AMB_SOLID else 0 if a < AMB_HAZE else a))
        im = fit(trim(im), side=next((v for k, v in AMB_SIDES.items() if name.startswith(k)), AMB_SIDE), resample=resample)
    elif name.startswith("heaptex_"):
        im = im.convert("RGB")
        s = min(im.size)
        left, top = (im.width - s) // 2, (im.height - s) // 2
        im = im.crop((left, top, left + s, top + s)).resize((HEAPTEX_SIDE, HEAPTEX_SIDE), resample)
    elif name.startswith("crack_"):
        im = im.convert("RGBA")
        im.putalpha(im.getchannel("A").point(lambda a: 255 if a >= AMB_SOLID else 0 if a < AMB_HAZE else a))
        im = im.resize((CRACK_SIDE, CRACK_SIDE), resample)
    elif name.startswith("ground_"):
        im = im.convert("RGB")
        s = min(im.size)
        left, top = (im.width - s) // 2, (im.height - s) // 2
        im = im.crop((left, top, left + s, top + s)).resize((GROUND_SIZE, GROUND_SIZE), resample)
    elif name.startswith("ui_profilebg_"):
        im = im.convert("RGB")
        tw, th = PROFILEBG_SIZE
        if im.width * th > im.height * tw:
            w = round(im.height * tw / th)
            im = im.crop(((im.width - w) // 2, 0, (im.width - w) // 2 + w, im.height))
        elif im.width * th < im.height * tw:
            h = round(im.width * th / tw)
            im = im.crop((0, (im.height - h) // 2, im.width, (im.height - h) // 2 + h))
        im = im.resize(PROFILEBG_SIZE, Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PROFILEBG_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("ui_profileframe_"):
        im = im.convert("RGBA").resize((PROFILEFRAME_SIDE, PROFILEFRAME_SIDE), Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("ui_levelframe_"):
        im = fit(im.convert("RGBA"), width=round(im.width * LEVELFRAME_HEIGHT / im.height), resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith(("ui_", "stamp_")):
        im = fit(trim(im.convert("RGBA")), side=UI_FLAT_SIDE, resample=Image.LANCZOS)
    elif name.startswith("paper_stroke_"):
        im = fit(trim(im.convert("RGBA")), width=PAPER_STROKE_WIDTH, resample=Image.LANCZOS)
        px = np.asarray(im).astype(float)
        luma = px[..., :3] @ np.array([0.3, 0.59, 0.11])
        dense = np.clip((STROKE_LIGHT - luma) / (STROKE_LIGHT - STROKE_DARK), STROKE_MIN, 1.0)
        alpha = (px[..., 3] / 255 * dense * 255).round().astype(np.uint8)
        out = np.zeros_like(px, dtype=np.uint8)
        out[..., :3] = 255
        out[..., 3] = alpha
        im = Image.fromarray(out, "RGBA")
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("paper_mark_"):
        im = fit(trim(im.convert("RGBA")), side=PAPER_MARK_SIDE, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("plank_"):
        im = fit(trim(im.convert("RGBA")), width=PLANK_WIDTH, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name in ("shop_wall", "shop_marble", "shop_pearl"):
        side = SHOP_WALL_SIDE if name == "shop_wall" else SHOP_CARD_SIDE
        im = im.convert("RGB").resize((side, side), Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name in ("shop_gold_trim", "shop_coral_corner"):
        im = trim(im.convert("RGBA"))
        im = fit(im, width=SHOP_TRIM_WIDTH, resample=Image.LANCZOS) if name == "shop_gold_trim" else fit(im, side=SHOP_CORNER_SIDE, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("scroll_"):
        im = fit(trim(im.convert("RGBA")), width=SCROLL_WIDTH, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name.startswith("paper_"):
        im = fit(trim(im.convert("RGBA")), width=PAPER_WIDTH, resample=Image.LANCZOS)
        dst = dst.with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=PAPER_QUALITY, method=6)
        return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"
    elif name == "workshop_bg":
        im = im.convert("RGB")
        im = fit(im, width=round(WORKSHOP_BG_HEIGHT * im.width / im.height), resample=resample)
    elif name == "home" or name.startswith("home_"):
        im = im.convert("RGB")
        im = fit(im, width=round(HOME_HEIGHT * im.width / im.height), resample=resample)
    else:
        return "пропущен (неизвестное имя)"
    dst = save_webp(im, dst)
    return f"{im.width}x{im.height}, {dst.stat().st_size // 1024} КБ (webp)"


def to_webp() -> None:
    before = after = 0
    for src in sorted(OUT.rglob("*.png")):
        before += src.stat().st_size
        im = Image.open(src)
        im.load()
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA")
        dst = save_webp(im, src)
        after += dst.stat().st_size
    print(f"PNG -> WebP: {before >> 20} МБ -> {after >> 20} МБ")


def main() -> None:
    if "--manifest-only" in sys.argv[1:]:
        write_manifest()
        return
    if "--to-webp" in sys.argv[1:]:
        to_webp()
        write_manifest()
        return
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv[1:]
    known = {p.name for p in RAW.iterdir() if p.is_dir()}
    styles = [a for a in args if a in known] or sorted(known)
    only = [a for a in args if a not in known]
    for style in styles:
        for src in sources(RAW / style):
            if only and not any(fnmatch.fnmatchcase(src.stem, a) for a in only):
                continue
            dst = (OUT / style / (folder(src.stem) if style == "flat" else Path()) / src.name).with_suffix(".webp")
            if not force and dst.exists() and dst.stat().st_mtime > src.stat().st_mtime + 1:
                print(f"{style}/{src.stem}: пропущен (готовый файл новее исходника, мог быть дорисован вручную; перезаписать: --force)")
                continue
            print(f"{style}/{src.stem}: {process(style, src.stem, src, dst)}")
    write_manifest()


def write_manifest() -> None:
    import json
    paths = {}
    for directory in sorted(OUT.iterdir()):
        if not directory.is_dir():
            continue
        entries = {}
        for file in sorted(directory.rglob("*")):
            if file.suffix not in (".png", ".webp"):
                continue
            if file.stem in entries:
                raise ValueError(f"Повтор имени изображения: {file}")
            entries[file.stem] = file.relative_to(directory).as_posix()
        paths[directory.name] = entries
    manifest = {style: sorted(entries) for style, entries in paths.items()}
    (ROOT / "client/src/game/artPaths.json").write_text(json.dumps(paths, ensure_ascii=False, indent=1) + chr(10), encoding="utf-8")
    path = ROOT / "client" / "src" / "game" / "artManifest.json"
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + chr(10), encoding="utf-8")
    print(f"манифест: {sum(len(v) for v in manifest.values())} картинок -> {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

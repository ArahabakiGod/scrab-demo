import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ITEMS = sorted(json.loads((ROOT / "shared/data/items.json").read_text(encoding="utf-8"))["items"],
               key=lambda item: len(item["id"]), reverse=True)
CATEGORIES = {"upgrade": "tools", "decor": "decor", "cosmetic": "cosmetics",
              "consumable": "consumables", "material": "items/materials",
              "junk": "items/junk", "collectible": "items/collectibles"}
SOURCE_ONLY = {"sheets", "originals", "unused", "map", "refs"}


def folder(name: str) -> Path:
    if name == "crab":
        return Path("crab")
    if name.startswith(("npc_", "merchant_")):
        return Path("npc") / name.split("_")[1]
    if name.startswith("item_"):
        item_name = name.removeprefix("item_")
        for item in ITEMS:
            if item_name == item["id"] or item_name.startswith(item["id"] + "_"):
                return Path(CATEGORIES[item["category"]])
        return Path("items")
    for prefixes, directory in (
        (("amb_",), "ambient"),
        (("ambient_", "ground_"), "terrain"),
        (("heap_", "heaptex_"), "heaps"),
        (("crack_", "debris_", "fx_"), "effects"),
        (("home",), "homes"),
        (("workshop_",), "npc/otter"),
        (("ui_",), "ui"),
        (("prop_pin_",), "markers"),
        (("prop_",), "props"),
    ):
        if name.startswith(prefixes):
            return Path(directory)
    return Path()


def sources(directory: Path) -> list[Path]:
    files = sorted(p for p in directory.rglob("*.png")
                   if not SOURCE_ONLY.intersection(p.relative_to(directory).parts[:-1]))
    names: set[str] = set()
    for file in files:
        if file.stem in names:
            raise ValueError(f"Повтор имени изображения: {file}")
        names.add(file.stem)
    return files

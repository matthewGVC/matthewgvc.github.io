"""Make the small headshots the screens show from the full ones the printed pieces use.

    python scripts/make-faces.py          assets/agents/<id>.png -> assets/agents/small/<id>.webp (160 px)

A headshot is a 1100 px cut-out of up to 1 MB. The workspace draws it as a circle of 40 px at most, so 160 px is
sharp on any phone. Run it after adding or changing a headshot (scripts/test-faces.js says when one is missing or old). Needs Pillow.
"""
import hashlib, json, pathlib
from PIL import Image

SRC = pathlib.Path(__file__).resolve().parent.parent / "assets" / "agents"
OUT = SRC / "small"
OUT.mkdir(exist_ok=True)
made = {}
for png in sorted(SRC.glob("*.png")):
    with Image.open(png) as im:
        im.convert("RGBA").resize((160, 160), Image.LANCZOS).save(OUT / (png.stem + ".webp"), "WEBP", quality=86, method=6)
    made[png.stem] = hashlib.sha256(png.read_bytes()).hexdigest()[:16]
    print(png.stem, (OUT / (png.stem + ".webp")).stat().st_size, "bytes")
(OUT / "made-from.json").write_text(json.dumps(made, indent=1) + "\n", encoding="utf8", newline="\n")

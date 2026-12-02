"""Turn the chosen generated images into web assets.
python cluster/select-art.py '<json {"portrait-burn": 1, ...}>'
  -> art/selected/<id>.png (full size, used as Blender textures)
  -> art/web/<group>/<name>.webp (sized for the game UI)
"""
import json
import os
import shutil
import sys

from PIL import Image

HOME = os.path.expanduser("~/decay-protocol/art")
RAW, SEL, WEB = (os.path.join(HOME, d) for d in ("raw", "selected", "web"))
SIZES = {"portrait": (320, 320), "move": (320, 320), "bg": (1600, 900), "card": (384, 512)}
FOLDER = {"portrait": "portraits", "move": "moves", "bg": "bg", "card": "bg"}

choice = json.loads(sys.argv[1])
for image_id, seed in choice.items():
    src = os.path.join(RAW, f"{image_id}-{seed}.png")
    os.makedirs(SEL, exist_ok=True)
    shutil.copy(src, os.path.join(SEL, f"{image_id}.png"))
    group = image_id.split("-")[0]
    name = image_id.split("-", 1)[1]
    out_dir = os.path.join(WEB, FOLDER[group])
    os.makedirs(out_dir, exist_ok=True)
    im = Image.open(src).convert("RGB").resize(SIZES[group], Image.LANCZOS)
    out = os.path.join(out_dir, f"{name}.webp")
    im.save(out, "WEBP", quality=80 if group != "bg" else 74, method=6)
    print(f"{image_id}-{seed} -> {os.path.relpath(out, HOME)} ({os.path.getsize(out) // 1024} KB)")

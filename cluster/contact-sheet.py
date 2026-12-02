"""Contact sheets of the generated art, one per prefix, for picking the best seed of each image.
python cluster/contact-sheet.py   ->  art/sheets/<prefix>.jpg
"""
import os
from collections import defaultdict

from PIL import Image, ImageDraw

HOME = os.path.expanduser("~/decay-protocol")
RAW, OUT = os.path.join(HOME, "art", "raw"), os.path.join(HOME, "art", "sheets")
os.makedirs(OUT, exist_ok=True)

groups = defaultdict(list)
for f in sorted(os.listdir(RAW)):
    if f.endswith(".png"):
        groups[f.split("-")[0]].append(f)

for prefix, files in groups.items():
    tile_w = 220 if prefix != "bg" else 330
    tiles = []
    for f in files:
        im = Image.open(os.path.join(RAW, f)).convert("RGB")
        im.thumbnail((tile_w, tile_w))
        canvas = Image.new("RGB", (tile_w, im.height + 22), (11, 16, 32))
        canvas.paste(im, (0, 0))
        ImageDraw.Draw(canvas).text((4, im.height + 4), f[:-4], fill=(220, 225, 255))
        tiles.append(canvas)
    cols = 6 if prefix != "bg" else 3
    rows = (len(tiles) + cols - 1) // cols
    th = max(t.height for t in tiles)
    sheet = Image.new("RGB", (cols * tile_w, rows * th), (5, 7, 15))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % cols) * tile_w, (i // cols) * th))
    sheet.save(os.path.join(OUT, f"{prefix}.jpg"), quality=85)
    print(prefix, len(files))

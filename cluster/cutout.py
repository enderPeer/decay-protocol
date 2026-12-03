"""Cut painted objects out of their backgrounds (rembg, MIT; ONNX models) and save trimmed RGBA WebP sprites.

    ~/venvs/decay-cut/bin/python cluster/cutout.py <model> <out dir> <max side px> <image> [<image> ...]
model: isnet-general-use | birefnet-general | u2net. Each sprite is trimmed to its visible pixels plus a small
margin, scaled so its longer side is <max side px>, and edge colours are pulled toward the object (no dark halo).
Also writes <out dir>/sheet.png: every sprite on a checkerboard, for review.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from rembg import new_session, remove

model, out, side, files = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4:]
os.makedirs(out, exist_ok=True)
session = new_session(model)
tiles = []
for f in files:
    im = Image.open(f).convert("RGB")
    cut = remove(im, session=session, post_process_mask=True)          # RGBA
    a = np.asarray(cut).astype(np.float32)
    alpha = a[..., 3] / 255.0
    alpha[alpha < 0.04] = 0                                             # drop faint haze
    ys, xs = np.where(alpha > 0.04)
    if not len(xs):
        print(f"{os.path.basename(f)}: nothing found")
        continue
    pad = int(0.03 * max(im.size))
    x0, x1 = max(0, xs.min() - pad), min(im.width, xs.max() + pad + 1)
    y0, y1 = max(0, ys.min() - pad), min(im.height, ys.max() + pad + 1)
    rgb = a[..., :3]
    # de-halo: where alpha is partial, push the colour toward the object's own colour (blur of opaque neighbours)
    solid = (alpha > 0.9)[..., None]
    k = 5
    acc = np.zeros_like(rgb); cnt = np.zeros(alpha.shape + (1,), np.float32)
    for dy in range(-k, k + 1, 2):
        for dx in range(-k, k + 1, 2):
            acc += np.roll(np.roll(rgb * solid, dy, 0), dx, 1)
            cnt += np.roll(np.roll(solid.astype(np.float32), dy, 0), dx, 1)
    fill = np.where(cnt > 0, acc / np.maximum(cnt, 1), rgb)
    edge = ((alpha > 0) & (alpha < 0.9))[..., None]
    rgb = np.where(edge, fill, rgb)
    img = Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8), "RGBA").crop((x0, y0, x1, y1))
    img.thumbnail((side, side), Image.LANCZOS)
    name = os.path.splitext(os.path.basename(f))[0]
    dst = os.path.join(out, name + ".webp")
    img.save(dst, "WEBP", quality=86, method=6)
    print(f"{name}: {img.width}x{img.height}  {os.path.getsize(dst) // 1024} KB")
    tiles.append((name, img))

if tiles:
    cell = side + 20
    cols = min(6, len(tiles))
    rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell, rows * (cell + 16)), (40, 40, 40))
    d = ImageDraw.Draw(sheet)
    for i, (name, img) in enumerate(tiles):
        x, y = (i % cols) * cell, (i // cols) * (cell + 16)
        for cy in range(0, cell, 16):                                   # checkerboard shows the transparency
            for cx in range(0, cell, 16):
                if (cx // 16 + cy // 16) % 2:
                    d.rectangle([x + cx, y + cy, x + cx + 15, y + cy + 15], fill=(70, 70, 70))
        sheet.paste(img, (x + (cell - img.width) // 2, y + (cell - img.height) // 2), img)
        d.text((x + 4, y + cell + 2), name, fill=(234, 229, 215))
    sheet.save(os.path.join(out, "sheet.png"))

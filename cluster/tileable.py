"""Turn a painted metal sheet into a seamless tile for the creature's SVG patterns.

    python tileable.py <in.png> <out.webp> <tile px> [crop fraction, default 0.7] [mean R,G,B]
1. Crop the middle (Z-Image likes to paint panel borders and rivets near the edges).
2. Blend with a half-offset copy so the tile wraps: the copy covers the borders, the original the middle cross.
3. Remove only the overall light gradient, sharpen the painted grain a little, and optionally
   shift the mean colour to the value measured from the painted pack.
"""
import sys

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

src, dst, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
frac = float(sys.argv[4]) if len(sys.argv) > 4 else 0.7
target = np.array([float(v) for v in sys.argv[5].split(",")]) if len(sys.argv) > 5 else None

im = Image.open(src).convert("RGB")
w, h = im.size
cw, ch = int(w * frac), int(h * frac)
im = im.crop(((w - cw) // 2, (h - ch) // 2, (w - cw) // 2 + cw, (h - ch) // 2 + ch)).resize((size, size), Image.LANCZOS)
a = np.asarray(im, dtype=np.float32)
o = np.roll(np.roll(a, size // 2, 0), size // 2, 1)          # the original's seams now sit on the centre cross
y, x = np.mgrid[0:size, 0:size].astype(np.float32) + .5
d_border = np.minimum(np.minimum(x, size - x), np.minimum(y, size - y))
d_cross = np.minimum(np.abs(x - size / 2), np.abs(y - size / 2))
wgt = (d_border / (d_border + d_cross + 1e-6))[..., None]    # 0 at the border (use the copy), 1 on the cross
out = a * wgt + o * (1 - wgt)
low = np.asarray(Image.fromarray(out.clip(0, 255).astype(np.uint8)).resize((2, 2), Image.BOX).resize((size, size), Image.BICUBIC), dtype=np.float32)
out = out - low + low.mean(axis=(0, 1))                      # no overall gradient, so repeats do not show as a grid
if target is not None:
    out = out - out.reshape(-1, 3).mean(axis=0) + target
img = Image.fromarray(out.clip(0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(radius=2, percent=120, threshold=1))
ImageEnhance.Contrast(img).enhance(1.2).save(dst, "WEBP", quality=88, method=6)
print(dst, size)

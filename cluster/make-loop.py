"""Turn generated frames into a seamless web loop: WebM (VP9) + MP4 (H.264) + a WebP poster.

    ~/venvs/decay-sfx/bin/python cluster/make-loop.py <frames dir> <name> <width> [crossfade frames] [fps]
The last frames are cross-faded into the first ones, so the clip wraps around without a jump.
Writes video/web/<name>.webm, <name>.mp4 and <name>-poster.webp.
"""
import glob
import os
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
from PIL import Image

HOME = os.path.expanduser("~/decay-protocol")
src, name, width = sys.argv[1], sys.argv[2], int(sys.argv[3])
xf = int(sys.argv[4]) if len(sys.argv) > 4 else 24
fps = int(sys.argv[5]) if len(sys.argv) > 5 else 24
out = os.path.join(HOME, "video", "web")
os.makedirs(out, exist_ok=True)

frames = [np.asarray(Image.open(f).convert("RGB"), dtype=np.float32) for f in sorted(glob.glob(os.path.join(src, "frame-*.png")))]
n = len(frames)
loop = []
for i in range(n - xf):
    if i < xf:
        w = (i + 0.5) / xf
        loop.append(frames[i] * w + frames[n - xf + i] * (1 - w))   # the end flows into the start
    else:
        loop.append(frames[i])
loop = [np.clip(f, 0, 255).astype(np.uint8) for f in loop]
h, w = loop[0].shape[:2]
height = int(round(width * h / w / 2) * 2)

Image.fromarray(loop[0]).resize((width, height), Image.LANCZOS).save(os.path.join(out, f"{name}-poster.webp"), quality=80, method=6)
raw = b"".join(f.tobytes() for f in loop)
base = [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{w}x{h}", "-r", str(fps), "-i", "-", "-vf", f"scale={width}:{height}:flags=lanczos", "-an", "-pix_fmt", "yuv420p"]
subprocess.run(base + ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "40", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2",
                       os.path.join(out, f"{name}.webm")], input=raw, check=True)
subprocess.run(base + ["-c:v", "libx264", "-crf", "27", "-preset", "slow", "-movflags", "+faststart",
                       os.path.join(out, f"{name}.mp4")], input=raw, check=True)
for ext in ("webm", "mp4"):
    p = os.path.join(out, f"{name}.{ext}")
    print(f"{name}.{ext}: {width}x{height}, {len(loop)} frames ({len(loop) / fps:.1f}s), {os.path.getsize(p) // 1024} KB")

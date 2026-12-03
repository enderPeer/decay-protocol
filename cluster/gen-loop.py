"""Animate stills into short ambient clips with Wan2.2 TI2V-5B (Apache-2.0), image-to-video.

    ~/bin/gpujob.sh 1 ~/venvs/decay-protocol/bin/python cluster/gen-loop.py cluster/loop-prompts.json
Writes video/raw/<id>-<seed>/frame-NNN.png; cluster/make-loop.py turns them into seamless web loops.
"""
import json
import os
import sys
import time

import numpy as np
import torch
from diffusers import AutoencoderKLWan, WanImageToVideoPipeline
from PIL import Image

HOME = os.path.expanduser("~/decay-protocol")
spec = json.load(open(sys.argv[1]))
model = os.path.join(HOME, "models", "Wan2.2-TI2V-5B-Diffusers")

t0 = time.time()
vae = AutoencoderKLWan.from_pretrained(model, subfolder="vae", torch_dtype=torch.float32)
pipe = WanImageToVideoPipeline.from_pretrained(model, vae=vae, torch_dtype=torch.bfloat16)
pipe.enable_model_cpu_offload()
mod = pipe.vae_scale_factor_spatial * pipe.transformer.config.patch_size[1]
print(f"model loaded in {time.time() - t0:.0f}s", flush=True)

for job in spec["jobs"]:
    img = Image.open(os.path.join(HOME, job["image"])).convert("RGB")
    area, ar = job.get("area", 704 * 1280), img.height / img.width
    h = int(round(np.sqrt(area * ar)) // mod * mod)
    w = int(round(np.sqrt(area / ar)) // mod * mod)
    img = img.resize((w, h), Image.LANCZOS)
    for seed in job["seeds"]:
        out = os.path.join(HOME, "video", "raw", f"{job['id']}-{seed}")
        if os.path.exists(os.path.join(out, "done")):
            continue
        os.makedirs(out, exist_ok=True)
        t = time.time()
        frames = pipe(image=img, prompt=job["prompt"], negative_prompt=spec["negative"], height=h, width=w,
                      num_frames=job.get("frames", 121), guidance_scale=job.get("cfg", 5.0),
                      num_inference_steps=job.get("steps", 50),
                      generator=torch.Generator("cpu").manual_seed(seed)).frames[0]
        for i, f in enumerate(frames):
            f = f if isinstance(f, Image.Image) else Image.fromarray((np.asarray(f) * 255).round().clip(0, 255).astype(np.uint8))
            f.save(os.path.join(out, f"frame-{i:03d}.png"))
        open(os.path.join(out, "done"), "w").write(f"{w}x{h} {len(frames)} frames")
        print(f"{job['id']}-{seed}: {w}x{h}, {len(frames)} frames in {time.time() - t:.0f}s", flush=True)

print(f"all done in {time.time() - t0:.0f}s", flush=True)

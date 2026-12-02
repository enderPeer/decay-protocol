"""Generate DECAY//PROTOCOL art with Z-Image-Turbo (Apache-2.0) on one GPU.

Usage on the rig (inside the venv, via the GPU job wrapper):
    ~/bin/gpujob.sh 1 ~/venvs/decay-protocol/bin/python cluster/gen-images.py cluster/art-prompts.json
Writes art/raw/<id>-<seed>.png and skips images that already exist, so it can be re-run.
"""
import json
import os
import sys
import time

import torch
from diffusers import ZImagePipeline

HOME = os.path.expanduser("~/decay-protocol")
OUT = os.path.join(HOME, "art", "raw")
os.makedirs(OUT, exist_ok=True)

spec = json.load(open(sys.argv[1]))
styles = spec["styles"]

t0 = time.time()
pipe = ZImagePipeline.from_pretrained(os.path.join(HOME, "models", "Z-Image-Turbo"), torch_dtype=torch.bfloat16)
try:
    pipe.to("cuda")
except torch.OutOfMemoryError:
    torch.cuda.empty_cache()
    pipe.enable_model_cpu_offload()
print(f"model loaded in {time.time() - t0:.0f}s on {torch.cuda.get_device_name(0)}", flush=True)

for job in spec["jobs"]:
    prompt = f"{job['prompt']}, {styles[job['style']]}"
    for seed in job.get("seeds", [1, 2]):
        path = os.path.join(OUT, f"{job['id']}-{seed}.png")
        if os.path.exists(path):
            continue
        t = time.time()
        image = pipe(
            prompt=prompt,
            height=job.get("h", 1024),
            width=job.get("w", 1024),
            num_inference_steps=9,   # 8 DiT forwards for the Turbo model
            guidance_scale=0.0,      # Turbo models use no guidance
            generator=torch.Generator("cuda").manual_seed(seed),
        ).images[0]
        image.save(path)
        print(f"{job['id']}-{seed}: {time.time() - t:.1f}s", flush=True)

print(f"all done in {time.time() - t0:.0f}s", flush=True)

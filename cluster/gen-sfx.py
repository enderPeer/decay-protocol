"""Generate sound-effect takes with MOSS-SoundEffect v2.0 (Apache-2.0) on one GPU.

    ~/bin/gpujob.sh 0 ~/venvs/decay-sfx/bin/python cluster/gen-sfx.py cluster/sfx-prompts.json
Writes audio/raw/<id>-<take>.wav (48 kHz mono) and skips sounds whose takes already exist.
"""
import json
import os
import sys
import time

import numpy as np
import soundfile as sf
import torch
from moss_soundeffect_v2 import MossSoundEffectPipeline

HOME = os.path.expanduser("~/decay-protocol")
OUT = os.path.join(HOME, "audio", "raw")
os.makedirs(OUT, exist_ok=True)
spec = json.load(open(sys.argv[1]))

t0 = time.time()
pipe = MossSoundEffectPipeline.from_pretrained(
    os.path.join(HOME, "models", "MOSS-SoundEffect-v2.0"), torch_dtype=torch.bfloat16, device="cuda")
print(f"model loaded in {time.time() - t0:.0f}s on {torch.cuda.get_device_name(0)}", flush=True)


for s in spec["sounds"]:
    takes = s.get("takes", spec.get("takes", 4))
    t = time.time()
    for k in range(takes):   # one take per call: a batch of four 30 s latents does not fit in 16 GB
        path = os.path.join(OUT, f"{s['id']}-{k}.wav")
        if os.path.exists(path):
            continue
        audio = pipe(prompt=s["prompt"], seconds=s["seconds"], num_inference_steps=spec.get("steps", 100),
                     cfg_scale=s.get("cfg", 4.0), seed=s.get("seed", 100) + k,
                     negative_prompt=s.get("negative", spec.get("negative", "")))
        sf.write(path, audio[0].float().cpu().numpy().T, pipe.sample_rate)
        torch.cuda.empty_cache()
    print(f"{s['id']}: {takes} takes in {time.time() - t:.1f}s", flush=True)

print(f"all done in {time.time() - t0:.0f}s", flush=True)

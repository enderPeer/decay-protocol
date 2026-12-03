"""Rank the sound-effect takes without ears: LAION CLAP text-audio similarity plus level checks.

    ~/venvs/decay-sfx/bin/python cluster/rank-sfx.py cluster/sfx-prompts.json
Writes audio/ranking.json (takes best first) and audio/sheet.png (a log spectrogram of every take).
"""
import json
import os
import sys

import numpy as np
import soundfile as sf
import torch
from PIL import Image, ImageDraw
from transformers import ClapModel, ClapProcessor

HOME = os.path.expanduser("~/decay-protocol")
RAW = os.path.join(HOME, "audio", "raw")
spec = json.load(open(sys.argv[1]))
dev = "cuda" if torch.cuda.is_available() else "cpu"
cdir = os.path.join(HOME, "models", "larger_clap_general")
model = ClapModel.from_pretrained(cdir).to(dev).eval()
proc = ClapProcessor.from_pretrained(cdir)


def db(x):
    return 20 * np.log10(max(float(x), 1e-9))


def levels(a, sr):
    peak = np.abs(a).max()
    env = np.sqrt(np.convolve(a ** 2, np.ones(sr // 100) / (sr // 100), mode="same"))  # 10 ms RMS
    on = np.where(env > peak * 10 ** (-40 / 20))[0]
    if peak < 1e-6 or not len(on):
        return {"peak": -120.0, "active": 0.0, "lead": 0.0, "rms": -120.0}
    seg = a[on[0]:on[-1] + 1]
    return {"peak": round(db(peak), 1), "active": round((on[-1] - on[0]) / sr, 3),
            "lead": round(on[0] / sr, 3), "rms": round(db(np.sqrt((seg ** 2).mean())), 1)}


def spectrogram(a, w=300, h=80):
    n = 1024
    hop = max(1, (len(a) - n) // w)
    frames = np.stack([a[i * hop:i * hop + n] * np.hanning(n) for i in range(w) if i * hop + n <= len(a)])
    s = 20 * np.log10(np.abs(np.fft.rfft(frames, axis=1)) + 1e-9)
    s = np.clip((s - s.max() + 80) / 80, 0, 1)
    rows = np.geomspace(2, s.shape[1] - 1, h).astype(int)
    return Image.fromarray((s[:, rows].T[::-1] * 255).astype(np.uint8)).resize((w, h)).convert("RGB")


def clap_inputs(audios, sr):
    try:
        return proc(audio=audios, sampling_rate=sr, return_tensors="pt")
    except TypeError:
        return proc(audios=audios, sampling_rate=sr, return_tensors="pt")


ranking, tiles = {}, []
for s in spec["sounds"]:
    takes = s.get("takes", spec.get("takes", 4))
    audios, rows = [], []
    for k in range(takes):
        a, sr = sf.read(os.path.join(RAW, f"{s['id']}-{k}.wav"), dtype="float32")
        a = a.mean(axis=1) if a.ndim > 1 else a
        audios.append(a[: sr * 10])  # CLAP looks at 10 s at most
        rows.append({"take": k, **levels(a, sr)})
    with torch.no_grad():
        t = proc(text=[s["prompt"]], return_tensors="pt", padding=True).to(dev)
        te = torch.nn.functional.normalize(model.get_text_features(**t), dim=-1)
        ae = torch.nn.functional.normalize(model.get_audio_features(**clap_inputs(audios, sr).to(dev)), dim=-1)
        sims = (ae @ te.T).squeeze(1).cpu().numpy()
    for r, c in zip(rows, sims):
        r["clap"] = round(float(c), 3)
        r["ok"] = bool(r["active"] > 0.03 and r["peak"] > -35)
    rows.sort(key=lambda r: (r["ok"], r["clap"]), reverse=True)
    ranking[s["id"]] = rows
    for r in rows:
        a, sr = sf.read(os.path.join(RAW, f"{s['id']}-{r['take']}.wav"), dtype="float32")
        a = a.mean(axis=1) if a.ndim > 1 else a
        img = spectrogram(a[: int(sr * min(s["seconds"], 6))])
        tile = Image.new("RGB", (300, 96), (13, 15, 13))
        tile.paste(img, (0, 0))
        ImageDraw.Draw(tile).text((3, 82), f"{s['id']}-{r['take']} clap {r['clap']:.2f} {r['active']:.2f}s {r['peak']:.0f}dB",
                                  fill=(234, 229, 215) if r["ok"] else (224, 90, 71))
        tiles.append((s["id"], tile))
    print(s["id"], [(r["take"], r["clap"]) for r in rows], flush=True)

json.dump(ranking, open(os.path.join(HOME, "audio", "ranking.json"), "w"), indent=1)
ids = list(ranking)
sheet = Image.new("RGB", (4 * 300, len(ids) * 96), (5, 6, 5))
col = {i: 0 for i in ids}
for sid, tile in tiles:
    sheet.paste(tile, (col[sid] * 300, ids.index(sid) * 96))
    col[sid] += 1
sheet.save(os.path.join(HOME, "audio", "sheet.png"))
print("ranking + sheet written", flush=True)

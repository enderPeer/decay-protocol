"""Export the chosen takes as game-ready MP3s: trimmed, faded and levelled; the ambience becomes a seamless loop.

    ~/venvs/decay-sfx/bin/python cluster/export-sfx.py [id=take ...]
Uses audio/ranking.json (best take first) unless an id=take override is given. Writes audio/web/<id>.mp3.
"""
import json
import os
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
import soundfile as sf

HOME = os.path.expanduser("~/decay-protocol")
RAW, WEB = os.path.join(HOME, "audio", "raw"), os.path.join(HOME, "audio", "web")
os.makedirs(WEB, exist_ok=True)
ranking = json.load(open(os.path.join(HOME, "audio", "ranking.json")))
override = dict(a.split("=", 1) for a in sys.argv[1:])
LEVEL = {"tick": -24.0, "click": -22.0, "ambient": -30.0}   # target RMS of the sound itself, dBFS
MAX_LEN = {"tick": 0.12, "click": 0.25}                      # seconds
FF = imageio_ffmpeg.get_ffmpeg_exe()


def db(x):
    return 20 * np.log10(max(float(x), 1e-9))


def trim(a, sr, max_len=None):
    peak = np.abs(a).max()
    env = np.sqrt(np.convolve(a ** 2, np.ones(sr // 200) / (sr // 200), mode="same"))  # 5 ms RMS
    on = np.where(env > peak * 10 ** (-45 / 20))[0]
    start = max(0, on[0] - int(0.004 * sr))
    end = min(len(a), on[-1] + int(0.03 * sr))
    if max_len:
        end = min(end, start + int(max_len * sr))
    a = a[start:end].copy()
    fade_in, fade_out = int(0.002 * sr), min(int(0.08 * sr), len(a) // 5)
    a[:fade_in] *= np.linspace(0, 1, fade_in)
    a[-fade_out:] *= np.linspace(1, 0, fade_out) ** 2
    return a


def seamless_loop(a, sr, xfade=2.0):
    n, x = len(a), int(xfade * sr)
    t = np.linspace(0, np.pi / 2, x)
    out = a[: n - x].copy()
    out[:x] = a[:x] * np.sin(t) + a[n - x:] * np.cos(t)   # equal-power: the end flows into the start
    return out


for sid, takes in ranking.items():
    k = int(override.get(sid, takes[0]["take"]))
    a, sr = sf.read(os.path.join(RAW, f"{sid}-{k}.wav"), dtype="float32")
    a = a.mean(axis=1) if a.ndim > 1 else a
    a = seamless_loop(a, sr) if sid == "ambient" else trim(a, sr, MAX_LEN.get(sid))
    rms = np.sqrt((a ** 2).mean())
    a *= 10 ** ((LEVEL.get(sid, -18.0) - db(rms)) / 20)
    if np.abs(a).max() > 0.89:          # keep peaks under -1 dBFS
        a *= 0.89 / np.abs(a).max()
    tmp = os.path.join(WEB, f"{sid}.tmp.wav")
    sf.write(tmp, a, sr)
    rate = "80k" if sid == "ambient" else "96k"
    subprocess.run([FF, "-y", "-loglevel", "error", "-i", tmp, "-ac", "1", "-ar", "44100",
                    "-codec:a", "libmp3lame", "-b:a", rate, os.path.join(WEB, f"{sid}.mp3")], check=True)
    os.remove(tmp)
    print(f"{sid:8s} take {k}  {len(a) / sr:5.2f}s  {os.path.getsize(os.path.join(WEB, sid + '.mp3')) // 1024} KB", flush=True)

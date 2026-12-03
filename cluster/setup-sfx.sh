#!/usr/bin/env bash
# Sound + animation toolchain for DECAY//PROTOCOL on rig A. User space only: no sudo, no system packages.
#   MOSS-SoundEffect v2.0 (Apache-2.0)   text-to-sound effects, own venv ~/venvs/decay-sfx
#   LAION CLAP larger_clap_general (Apache-2.0)   ranks the takes against their prompts
#   Wan2.2 TI2V-5B (Apache-2.0)          image-to-video loops, in the art venv ~/venvs/decay-protocol
#   imageio-ffmpeg                       a static ffmpeg for MP3 / WebM / MP4 encoding
set -euo pipefail
P=~/decay-protocol
mkdir -p "$P/vendor" "$P/models" "$P/audio" "$P/video" "$P/logs"

# --- MOSS-SoundEffect in its own venv (its package pins its own torch) ---
[ -d ~/venvs/decay-sfx ] || python3 -m venv ~/venvs/decay-sfx
V=~/venvs/decay-sfx/bin
"$V/pip" install -q --upgrade pip
[ -d "$P/vendor/MOSS-TTS" ] || git clone --depth 1 https://github.com/OpenMOSS/MOSS-TTS.git "$P/vendor/MOSS-TTS"
(cd "$P/vendor/MOSS-TTS/moss_soundeffect_v2" && "$V/pip" install -q --extra-index-url https://download.pytorch.org/whl/cu128 -e ".[torch-cu128]")
"$V/pip" install -q huggingface_hub soundfile transformers imageio-ffmpeg pillow
"$V/python" - <<'EOF'
import os
from huggingface_hub import snapshot_download
m = os.path.expanduser('~/decay-protocol/models')
snapshot_download('OpenMOSS-Team/MOSS-SoundEffect-v2.0', local_dir=f'{m}/MOSS-SoundEffect-v2.0')
snapshot_download('laion/larger_clap_general', local_dir=f'{m}/larger_clap_general')
import imageio_ffmpeg
print('ffmpeg:', imageio_ffmpeg.get_ffmpeg_exe())
EOF

# --- Wan2.2 image-to-video in the existing art venv (diffusers from git) ---
A=~/venvs/decay-protocol/bin
"$A/pip" install -q ftfy imageio imageio-ffmpeg
"$A/python" - <<'EOF'
import os
from huggingface_hub import snapshot_download
snapshot_download('Wan-AI/Wan2.2-TI2V-5B-Diffusers', local_dir=os.path.expanduser('~/decay-protocol/models/Wan2.2-TI2V-5B-Diffusers'))
import torch, diffusers
from diffusers import WanImageToVideoPipeline
print('torch', torch.__version__, 'diffusers', diffusers.__version__, 'wan i2v ok')
EOF
echo SETUP-DONE

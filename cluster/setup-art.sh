#!/usr/bin/env bash
# Art toolchain for DECAY//PROTOCOL on a GPU rig (user space only):
#   Blender 4.5 LTS (official tarball) + Z-Image-Turbo (Apache-2.0) via diffusers in its own venv.
# Usage on the rig:  bash ~/decay-protocol/cluster/setup-art.sh > ~/decay-protocol/logs/setup.log 2>&1
set -euo pipefail
P="$HOME/decay-protocol"
VENV="$HOME/venvs/decay-protocol"
mkdir -p "$P"/{blender,models,art,logs}
log(){ echo "[$(date +%T)] $*"; }

if [ ! -x "$P/blender/blender" ]; then
  log "downloading Blender 4.5.5 LTS"
  curl -sSL https://download.blender.org/release/Blender4.5/blender-4.5.5-linux-x64.tar.xz | tar -xJ -C "$P/blender" --strip-components=1
fi
log "blender libraries not found: $(ldd "$P/blender/blender" | grep 'not found' | awk '{print $1}' | tr '\n' ' ')"

[ -d "$VENV" ] || python3 -m venv "$VENV"
. "$VENV/bin/activate"
log "installing PyTorch (CUDA 12.8 build) and diffusers"
pip install -q -U pip
pip install -q torch --index-url https://download.pytorch.org/whl/cu128
pip install -q "git+https://github.com/huggingface/diffusers" transformers accelerate safetensors sentencepiece protobuf pillow huggingface_hub
python -c 'import torch; print("torch", torch.__version__, "cuda", torch.cuda.is_available())'

log "downloading Z-Image-Turbo"
python - <<'PY'
import os
from huggingface_hub import snapshot_download
p = snapshot_download("Tongyi-MAI/Z-Image-Turbo", local_dir=os.path.expanduser("~/decay-protocol/models/Z-Image-Turbo"))
print("model at", p)
PY
du -sh "$P/models/Z-Image-Turbo"
log "setup done"

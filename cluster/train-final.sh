#!/usr/bin/env bash
# Final self-play training of the game's champions (CPU only, no GPU).
# Usage on a rig:  bash cluster/train-final.sh <run> <threads> <minutes>
# Rules come from cluster/final-rules.json (the balance study's pick).
cd "$HOME/decay-protocol" || exit 1
RUN=$1; THREADS=$2; MIN=$3
RULES=$(tr -d '\r\n ' < cluster/final-rules.json)
mkdir -p logs
rm -rf "ai/runs/$RUN"
tmux new-session -d -s "decay-train-$RUN" "node ai/evolve.js --run $RUN --threads $THREADS --pop 128 --games 10 --minutes $MIN --rules '$RULES' > logs/train-$RUN.log 2>&1"
tmux ls | grep "decay-train-$RUN"

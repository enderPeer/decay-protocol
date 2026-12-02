#!/usr/bin/env bash
# Balance study: evolve under several rule variants at the same time (CPU only),
# then compare their metas with ai/analyze.js.
# Usage on a rig:  bash cluster/balance-study.sh [minutes] [threads-per-run]
cd "$HOME/decay-protocol" || exit 1
MIN=${1:-10}; THREADS=${2:-6}; ROUND=${3:-1}
mkdir -p logs
declare -A V
if [ "$ROUND" = 1 ]; then   # round 1: how much free thinking per round?
  V=([bal-v0]='{}' [bal-ft2]='{"freeThoughts":2}' [bal-ft3]='{"freeThoughts":3}' [bal-ft4]='{"freeThoughts":4}')
else                        # round 2: free thinking plus a weaker Drain heal
  V=([bal-ft3-dh5]='{"freeThoughts":3,"drainHeal":0.5}' [bal-ft4-dh5]='{"freeThoughts":4,"drainHeal":0.5}'
     [bal-ft5-dh5]='{"freeThoughts":5,"drainHeal":0.5}' [bal-ft4-dh0]='{"freeThoughts":4,"drainHeal":0}')
fi
for run in "${!V[@]}"; do
  rm -rf "ai/runs/$run"
  tmux new-session -d -s "decay-$run" "node ai/evolve.js --run $run --threads $THREADS --pop 96 --games 8 --minutes $MIN --rules '${V[$run]}' > logs/$run.log 2>&1"
done
tmux ls | grep decay-

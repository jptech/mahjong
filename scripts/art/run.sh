#!/usr/bin/env bash
# Generate artwork with Codex imagegen.
# Usage: scripts/art/run.sh [name ...]   (default: every prompt in scripts/art/*.txt whose PNG is missing)
set -u
cd "$(dirname "$0")/../.."
mkdir -p assets/gen scripts/art/logs
JOBS=${JOBS:-4}
names=("$@")
if [ ${#names[@]} -eq 0 ]; then
  for f in scripts/art/*.txt; do n=$(basename "$f" .txt); [ -f "assets/gen/$n.png" ] || names+=("$n"); done
fi
gen() {
  local n=$1
  codex exec --sandbox workspace-write --skip-git-repo-check "$(cat "scripts/art/$n.txt")" > "scripts/art/logs/$n.log" 2>&1
  if [ -f "assets/gen/$n.png" ]; then echo "ok $n"; else echo "FAIL $n"; fi
}
for n in "${names[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do sleep 2; done
  gen "$n" &
done
wait

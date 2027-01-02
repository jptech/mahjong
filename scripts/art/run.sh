#!/usr/bin/env bash
# Generate artwork with Codex imagegen.
# Usage: scripts/art/run.sh [name ...]   (default: every prompt in scripts/art/*.txt whose PNG is missing)
# MODEL picks the Codex model, JOBS how many run at once.
set -u
cd "$(dirname "$0")/../.."
mkdir -p assets/gen scripts/art/logs
JOBS=${JOBS:-4}
MODEL=${MODEL:-gpt-6.2-sol}
names=("$@")
if [ ${#names[@]} -eq 0 ]; then
  for f in scripts/art/*.txt; do n=$(basename "$f" .txt); [ -f "assets/gen/$n.png" ] || names+=("$n"); done
fi
gen() {
  local n=$1 like=()
  # a figure is drawn after its character's portrait
  local portrait="assets/gen/portrait-${n#figure-}.png"
  [ "$n" != "${n#figure-}" ] && [ -f "$portrait" ] && like=(-i "$PWD/$portrait")
  codex exec -m "$MODEL" --sandbox workspace-write --skip-git-repo-check "$(cat "scripts/art/$n.txt") Make only the image: change no code and run no tests." ${like[@]+"${like[@]}"} < /dev/null > "scripts/art/logs/$n.log" 2>&1
  if [ -f "assets/gen/$n.png" ]; then echo "ok $n"; else echo "FAIL $n"; fi
}
for n in "${names[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do sleep 2; done
  gen "$n" &
done
wait

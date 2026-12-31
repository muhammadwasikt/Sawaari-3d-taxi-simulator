#!/usr/bin/env bash
# Builds Sawari from the last commit with and without this folder and compares every file.
# Usage: tools/check-sawari.sh <empty-work-dir>
set -euo pipefail
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel); work=$1
for d in with without; do mkdir -p "$work/$d"; git -C "$root" archive HEAD | tar -x -C "$work/$d"; done
rm -rf "$work/without/surjani-town"
(cd "$work/with" && npm ci --silent --no-audit --no-fund)
ln -s "$work/with/node_modules" "$work/without/node_modules"
(cd "$work/with" && npx vite build >"$work/with.log" 2>&1) & a=$!
(cd "$work/without" && npx vite build >"$work/without.log" 2>&1) & b=$!
wait $a; wait $b
diff -r "$work/with/dist" "$work/without/dist" && echo "Sawari the same: $(find "$work/with/dist" -type f | wc -l) files, $(du -sh "$work/with/dist" | cut -f1)"
git -C "$root" diff --stat "$(git -C "$root" merge-base HEAD origin/main)" HEAD -- . ':!surjani-town' | tail -1 | sed 's/^/changed outside the folder: /'

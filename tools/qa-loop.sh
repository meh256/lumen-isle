#!/usr/bin/env bash
# One QA pass: syntax-check modules, deploy to the Frame, run the Frame perf test, take Mac screenshots.
# Usage: tools/qa-loop.sh [tag]     Screenshots land in $LUMEN_QA_DIR (default: session scratchpad).
cd "$(dirname "$0")/.."
OUT="${LUMEN_QA_DIR:-${TMPDIR:-/tmp}}"
TAG="${1:-$(date +%H%M)}"
mkdir -p "$OUT"
echo "#### $(date '+%Y-%m-%d %H:%M:%S %Z')  tag=$TAG"
echo "--- sizes"; wc -c main.js world/*.js world/*/*.js 2>/dev/null | sed 's/^/  /'
echo "--- syntax"
for f in main.js world/*.js world/*/*.js; do [ -f "$f" ] && { node --check "$f" 2>&1 | head -5 || true; }; done
echo "--- deploy"; tools/deploy.sh 2>&1 | tail -3
echo "--- frame (sunset)"; node tools/frame-test.mjs ${BREAKDOWN:+--breakdown} --out "$OUT/frame-$TAG.png" 2>&1
echo "--- frame (night, no probe)"; node tools/frame-test.mjs --query "debug&time=0.95" --no-probe --secs 4 --out "$OUT/frame-$TAG-night.png" 2>&1 | grep -E "^(perf|draw|console|  \[|scene)"
echo "--- mac shots"
i=0
for q in "cam=0,1.6,6,0,-5&time=0.72&debug" "cam=0,30,70,0,-20" "time=0.95" "cam=0,1.7,-10,0,-8&time=0.5" "cam=3,1.6,3,60,-5&time=0.72"; do
  i=$((i+1))
  ( node tools/shot.mjs "$OUT/mac-$TAG-$i.png" "$q" 7000 2>&1 | grep -v -e "modules Array" -e favicon.ico | awk -v p="  [$i $q] " '{print p $0}' ) &
  wait   # the local python http.server is single-threaded: one load at a time
done
wait
# leave the Frame tab on the default sunset view
node tools/frame-test.mjs --query "debug" --no-probe --secs 1 --out "$OUT/frame-$TAG-final.png" >/dev/null 2>&1
echo "#### done $(date '+%H:%M:%S')"

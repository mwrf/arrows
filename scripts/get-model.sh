#!/usr/bin/env bash
# Creates public/model/darts.onnx from the published dart-sense weights if it is
# missing. The model's licence does not allow redistribution, so it is never
# committed; each build fetches and converts it instead.
set -euo pipefail
cd "$(dirname "$0")/.."

COMMIT=6cbcb9192c30157415a8ef8658ece17cda044a85
SHA256=d96cef1b19096f14137188f5b02924b25abd66707e1163a7b1285f6c703d2181
OUT=public/model/darts.onnx
CACHE=node_modules/.cache/darts-$SHA256.onnx # Vercel keeps node_modules between builds

mkdir -p public/model "$(dirname "$CACHE")"
[ -s "$OUT" ] && exit 0
if [ -s "$CACHE" ]; then cp "$CACHE" "$OUT"; exit 0; fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL "https://raw.githubusercontent.com/bnww/dart-sense/$COMMIT/weights.pt" -o "$work/weights.pt"
echo "$SHA256  $work/weights.pt" | sha256sum -c -

python3 -m venv "$work/venv" 2>/dev/null || uv venv --seed "$work/venv"
pip="$work/venv/bin/pip install -q --disable-pip-version-check"
# The CPU-only build is far smaller; fall back to PyPI where that index is blocked.
$pip torch==2.16.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu ||
  $pip torch==2.16.0 torchvision==0.29.2
$pip ultralytics==8.4.253 opencv-python-headless onnx==1.24.0 onnxslim==0.1.101
"$work/venv/bin/python" scripts/export_model.py "$work/weights.pt" "$OUT"
cp "$OUT" "$CACHE"

#!/usr/bin/env bash
# scripts/package.sh
# 把扩展打包成可上传到 Chrome Web Store 或直接拖进 chrome://extensions 的 zip。
set -euo pipefail

cd "$(dirname "$0")/.."

NAME="api-double"
VERSION=$(python3 -c "import json,sys; print(json.load(open('manifest.json'))['version'])")
OUT="${NAME}-${VERSION}.zip"

STAGE=$(mktemp -d)
ROOT="$(pwd)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/$NAME"

# 只拷运行时文件；不打包开发用脚本与 .claude 状态
for f in manifest.json background.js popup.css popup.js README.md; do
  cp "$f" "$STAGE/$NAME/"
done
cp -R pages lib icons "$STAGE/$NAME/"

rm -f "$OUT"
( cd "$STAGE" && zip -qr "$ROOT/$OUT" "$NAME" -x "*.DS_Store" )

echo "✓ 已生成 $OUT"
ls -lh "$OUT"

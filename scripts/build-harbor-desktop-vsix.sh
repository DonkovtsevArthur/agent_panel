#!/usr/bin/env bash
set -euo pipefail

# Сборка VSIX расширения Harbor Agents с payload Harbor Desktop для одной
# платформы — чтобы пользователь на корп ноуте с блокировкой exe установил
# плагин (VSIX) и запустил Desktop из него (развёртывание без установщика).
#
# Использование (из корня репозитория):
#   scripts/build-harbor-desktop-vsix.sh --win-x64 path/to/HarborDesktop-0.1.0-win-x64.zip
#   scripts/build-harbor-desktop-vsix.sh --mac-arm64 path/to/HarborDesktop-0.1.0-mac-arm64.zip
#
# Портативный архив делает desktop/package-portable.mjs (Windows: exe + runtime,
# macOS: .app). Inside VSIX: payload/<zip> + payload/manifest.json (sha256).
# Результат: desktop/build/releases/vscode-agent-panel-<ext-ver>-desktop-<platform>.vsix + SHA256SUMS.

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$REPO/desktop/build/releases"
CACHE="$REPO/desktop/build/download"
source "$REPO/scripts/lib/harbor-desktop-payload.sh"

ONLY=""
ZIP=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --only)      ONLY="$2"; shift 2 ;;
    --win-x64)   ONLY="win-x64"; ZIP="$2"; shift 2 ;;
    --win-arm64) ONLY="win-arm64"; ZIP="$2"; shift 2 ;;
    --mac-arm64) ONLY="mac-arm64"; ZIP="$2"; shift 2 ;;
    --mac-x64)   ONLY="mac-x64"; ZIP="$2"; shift 2 ;;
    -h|--help)   sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Неизвестный аргумент: $1 (см. --help)" >&2; exit 1 ;;
  esac
done

[[ -n "$ONLY" ]] || { echo "Укажите платформу: --win-x64 <zip> (см. --help)" >&2; exit 1; }
[[ -n "$ZIP" ]] || { echo "Нужен портативный архив: --$ONLY <zip>" >&2; exit 1; }

mkdir -p "$OUT" "$CACHE"
if [[ ! -x "$REPO/node_modules/.bin/vsce" ]]; then
  echo "==> npm install (repo)"
  (cd "$REPO" && npm install --no-audit --no-fund)
fi
EXT_VER="$(node -p "require('$REPO/package.json').version")"
DESKTOP_VER="$(desktop_version "$REPO")"

make_desktop_payload "$ONLY" "$ZIP" "$DESKTOP_VER"
rm -rf "$REPO/payload"
cp -R "$PAYLOAD_DIR" "$REPO/payload"

stage="$OUT/.stage-$ONLY.vsix"
rm -f "$stage"
(cd "$REPO" && node_modules/.bin/vsce package --out "$stage" >/dev/null)
rm -rf "$REPO/payload"

outvsix="$OUT/vscode-agent-panel-$EXT_VER-desktop-$ONLY.vsix"
mv "$stage" "$outvsix"
(cd "$OUT" && rm -f SHA256SUMS && shasum -a 256 vscode-agent-panel-*-desktop-*.vsix > SHA256SUMS)
echo "==> Готово: $outvsix  $(desktop_fsize "$outvsix") байт  sha256=$(desktop_sha256 "$outvsix")"

#!/usr/bin/env bash
set -euo pipefail

# Сборка релизных vsix OpenCode Deploy для VS Code — фаза 4 плана
# (docs/opencode-desktop-plugin-research.md, §9).
#
# Использование (из корня репозитория):
#   scripts/build-opencode-vscode-vsix.sh
#   scripts/build-opencode-vscode-vsix.sh --only mac-arm64
#   scripts/build-opencode-vscode-vsix.sh --win-x64 path/to/portable-win-x64.zip
#
# Платформы и кэш артефактов общие с build-opencode-plugin-zips.sh
# (scripts/lib/opencode-payload.sh): mac/x86_64-linux/ARM-linux качаются с
# официального CDN (пин версии: OPENCODE_VERSION, по умолчанию 2.4.0),
# Windows — portable-zip, передаётся явно через --win-x64 / --win-arm64.
#
# Каждый vsix содержит payload/ (артефакт + manifest.json с sha256) и
# LICENSE-OPENCODE.txt (MIT) — структура одинакова с JetBrains-плагином.
#
# Результат: vscode-opencode-deploy/build/releases/
#            opencode-deploy-<ext-ver>-<platform>.vsix + SHA256SUMS.

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJ="$REPO/jetbrains-opencode" # общий кэш артефактов
VSC="$REPO/vscode-opencode-deploy"
OUT="$VSC/build/releases"
CACHE="$PROJ/build/download"
CDN="https://opencode.ai/update/api/latest/desktop/opencode"

OC_VERSION="${OPENCODE_VERSION:-2.4.0}"
ONLY=""
WIN_X64=""
WIN_ARM64=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --only)       ONLY="$2"; shift 2 ;;
    --win-x64)    WIN_X64="$2"; shift 2 ;;
    --win-arm64)  WIN_ARM64="$2"; shift 2 ;;
    -h|--help)    sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Неизвестный аргумент: $1 (см. --help)" >&2; exit 1 ;;
  esac
done

# Общие функции сборки payload (sha256 / fsize / download / make_payload)
source "$REPO/scripts/lib/opencode-payload.sh"

mkdir -p "$OUT" "$CACHE"
fetch_license

# Зависимости расширения (vsce + adm-zip) — однократная установка
if [[ ! -x "$VSC/node_modules/.bin/vsce" ]]; then
  echo "==> npm install ($VSC)"
  (cd "$VSC" && npm install --no-audit --no-fund)
fi
EXT_VER="$(node -p "require('$VSC/package.json').version")"
VSCE="$VSC/node_modules/.bin/vsce"

make_vsix() { # $1 = platform, $2.. = файлы payload (пути)
  local platform="$1"; shift
  echo "==> vsix: $platform"
  # Общий билд payload (файлы + manifest.json) — результат в $PAYLOAD_DIR
  make_payload "$platform" "$@"

  # Стажируем payload в каталог расширения: в vsix он лежит как extension/payload
  rm -rf "$VSC/payload" "$VSC/LICENSE-OPENCODE.txt"
  cp -R "$PAYLOAD_DIR" "$VSC/payload"
  cp "$CACHE/LICENSE-OPENCODE.txt" "$VSC/LICENSE-OPENCODE.txt"

  local stage="$OUT/.stage-$platform.vsix"
  rm -f "$stage"
  (cd "$VSC" && "$VSCE" package --out "$stage" >/dev/null)

  local outvsix="$OUT/opencode-deploy-$EXT_VER-$platform.vsix"
  mv "$stage" "$outvsix"
  rm -rf "$VSC/payload" "$VSC/LICENSE-OPENCODE.txt"
  echo "    → $(basename "$outvsix")  $(fsize "$outvsix") байт  sha256=$(sha256 "$outvsix")"
}

want() { [[ -z "$ONLY" || "$ONLY" == "$1" ]]; }

if want mac-arm64; then
  download opencode-desktop-mac-arm64.dmg
  make_vsix mac-arm64 "$CACHE/opencode-desktop-mac-arm64.dmg"
fi
if want mac-x64; then
  download opencode-desktop-mac-x64.dmg
  make_vsix mac-x64 "$CACHE/opencode-desktop-mac-x64.dmg"
fi
if want linux-x64; then
  download opencode-desktop-linux-x86_64.AppImage
  make_vsix linux-x64 "$CACHE/opencode-desktop-linux-x86_64.AppImage"
fi
if want linux-arm64; then
  download opencode-desktop-linux-arm64.AppImage
  make_vsix linux-arm64 "$CACHE/opencode-desktop-linux-arm64.AppImage"
fi
if want win-x64; then
  if [[ -n "$WIN_X64" ]]; then
    make_vsix win-x64 "$WIN_X64"
  else
    echo "⚠ win-x64 пропущен: нужен --win-x64 <portable.zip>" >&2
    echo "  (установить opencode-desktop-win-x64.exe на эталонной машине," >&2
    echo "   найти каталог установки, упаковать его содержимое в zip;" >&2
    echo "   готовый portable-win-x64.zip уже есть в релизах JetBrains-плагина)" >&2
  fi
fi
if want win-arm64; then
  if [[ -n "$WIN_ARM64" ]]; then
    make_vsix win-arm64 "$WIN_ARM64"
  else
    echo "⚠ win-arm64 пропущен: нужен --win-arm64 <portable.zip>" >&2
  fi
fi

shopt -s nullglob
vsixes=("$OUT"/opencode-deploy-*.vsix)
if (( ${#vsixes[@]} )); then
  (cd "$OUT" && rm -f SHA256SUMS && shasum -a 256 opencode-deploy-*.vsix > SHA256SUMS)
fi
echo "==> Готово: $OUT"
ls -la "$OUT"

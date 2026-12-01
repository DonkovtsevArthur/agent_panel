#!/usr/bin/env bash
set -euo pipefail

# Сборка релизных zip OpenCode Deploy — фаза 4 плана
# (docs/opencode-desktop-plugin-research.md, §6 «Сборка релиза»).
#
# Использование (из корня репозитория):
#   scripts/build-opencode-plugin-zips.sh
#   scripts/build-opencode-plugin-zips.sh --only mac-arm64
#   scripts/build-opencode-plugin-zips.sh --win-x64 path/to/portable-win-x64.zip
#
# Платформы: mac-arm64, mac-x64, linux-x64, linux-arm64 — артефакты качаются
# с официального CDN (пин версии: OPENCODE_VERSION, по умолчанию 2.4.0).
# Windows (win-x64 / win-arm64): portable-zip — дерево файлов после установки
# официального exe на эталонной Windows-машине — передаётся явно через
# --win-x64 / --win-arm64; без аргумента ветка пропускается с предупреждением.
#
# Результат: jetbrains-opencode/build/releases/opencode-deploy-<ver>-<platform>.zip
#            + SHA256SUMS.

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJ="$REPO/jetbrains-opencode"
OUT="$PROJ/build/releases"
CACHE="$PROJ/build/download"
CDN="https://opencode.ai/update/api/latest/desktop/opencode"
LICENSE_URL="https://raw.githubusercontent.com/anomalyco/opencode/dev/LICENSE"

OC_VERSION="${OPENCODE_VERSION:-2.4.0}"
ONLY=""
WIN_X64=""
WIN_ARM64=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --only)       ONLY="$2"; shift 2 ;;
    --win-x64)    WIN_X64="$2"; shift 2 ;;
    --win-arm64)  WIN_ARM64="$2"; shift 2 ;;
    -h|--help)    sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Неизвестный аргумент: $1 (см. --help)" >&2; exit 1 ;;
  esac
done

# Общие функции сборки payload (sha256 / fsize / download / make_payload)
# — общий код с scripts/build-opencode-vscode-vsix.sh (§9 плана).
source "$REPO/scripts/lib/opencode-payload.sh"

# JDK21 для Gradle (как в jetbrains/ и jetbrains-opencode/)
if [[ -z "${JAVA_HOME:-}" && -d /opt/homebrew/opt/openjdk@21 ]]; then
  export JAVA_HOME=/opt/homebrew/opt/openjdk@21
fi

echo "==> Сборка плагина (buildPlugin)"
(cd "$PROJ" && ./gradlew buildPlugin --console=plain -q)

PLUGIN_VER="$(grep -m1 'version = "' "$PROJ/build.gradle.kts" | sed 's/.*version = "\([^"]*\)".*/\1/')"
BASE_ZIP="$PROJ/build/distributions/opencode-deploy-$PLUGIN_VER.zip"
[[ -f "$BASE_ZIP" ]] || { echo "Не найден базовый zip: $BASE_ZIP" >&2; exit 1; }
echo "    плагин $PLUGIN_VER, OpenCode $OC_VERSION"

mkdir -p "$OUT" "$CACHE"
fetch_license

make_zip() { # $1 = platform, $2.. = файлы payload (пути)
  local platform="$1"; shift
  echo "==> zip: $platform"
  # Общий билд payload (файлы + manifest.json) — результат в $PAYLOAD_DIR (scripts/lib/)
  make_payload "$platform" "$@"

  local stage="$OUT/stage-$platform"
  rm -rf "$stage"
  mkdir -p "$stage"
  unzip -q "$BASE_ZIP" -d "$stage"
  local root="$stage/opencode-deploy"
  mkdir -p "$root"
  cp -R "$PAYLOAD_DIR" "$root/payload"
  cp "$CACHE/LICENSE-OPENCODE.txt" "$root/LICENSE-OPENCODE.txt"

  local outzip="$OUT/opencode-deploy-$PLUGIN_VER-$platform.zip"
  rm -f "$outzip"
  (cd "$stage" && zip -qr "$outzip" opencode-deploy)
  rm -rf "$stage"
  echo "    → $(basename "$outzip")  $(fsize "$outzip") байт  sha256=$(sha256 "$outzip")"
}

want() { [[ -z "$ONLY" || "$ONLY" == "$1" ]]; }

if want mac-arm64; then
  download opencode-desktop-mac-arm64.dmg
  make_zip mac-arm64 "$CACHE/opencode-desktop-mac-arm64.dmg"
fi
if want mac-x64; then
  download opencode-desktop-mac-x64.dmg
  make_zip mac-x64 "$CACHE/opencode-desktop-mac-x64.dmg"
fi
if want linux-x64; then
  download opencode-desktop-linux-x86_64.AppImage
  make_zip linux-x64 "$CACHE/opencode-desktop-linux-x86_64.AppImage"
fi
if want linux-arm64; then
  download opencode-desktop-linux-arm64.AppImage
  make_zip linux-arm64 "$CACHE/opencode-desktop-linux-arm64.AppImage"
fi
if want win-x64; then
  if [[ -n "$WIN_X64" ]]; then
    make_zip win-x64 "$WIN_X64"
  else
    echo "⚠ win-x64 пропущен: нужен --win-x64 <portable.zip>" >&2
    echo "  (установить opencode-desktop-win-x64.exe на эталонной машине," >&2
    echo "   найти каталог установки, упаковать его содержимое в zip)" >&2
  fi
fi
if want win-arm64; then
  if [[ -n "$WIN_ARM64" ]]; then
    make_zip win-arm64 "$WIN_ARM64"
  else
    echo "⚠ win-arm64 пропущен: нужен --win-arm64 <portable.zip>" >&2
  fi
fi

shopt -s nullglob
zips=("$OUT"/opencode-deploy-*.zip)
if (( ${#zips[@]} )); then
  (cd "$OUT" && rm -f SHA256SUMS && shasum -a 256 opencode-deploy-*.zip > SHA256SUMS)
fi
echo "==> Готово: $OUT"
ls -la "$OUT"

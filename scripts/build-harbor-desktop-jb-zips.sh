#!/usr/bin/env bash
set -euo pipefail

# Сборка per-platform zip плагина Harbor Agents (JetBrains) с payload
# Harbor Desktop — развёртывание Desktop из плагина без exe-установщика.
#
# Использование (из корня репозитория):
#   scripts/build-harbor-desktop-jb-zips.sh --win-x64 path/to/HarborDesktop-0.1.0-win-x64.zip
#   scripts/build-harbor-desktop-jb-zips.sh --mac-arm64 path/to/HarborDesktop-0.1.0-mac-arm64.zip
#
# В zip плагина рядом с lib/ кладётся payload/ (<zip> + manifest.json).
# Результат: jetbrains/build/releases/harbor-agents-<ver>-<platform>.zip + SHA256SUMS.

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JB="$REPO/jetbrains"
OUT="$JB/build/releases"
CACHE="$JB/build/download"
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
    -h|--help)   sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Неизвестный аргумент: $1 (см. --help)" >&2; exit 1 ;;
  esac
done

[[ -n "$ONLY" ]] || { echo "Укажите платформу: --win-x64 <zip> (см. --help)" >&2; exit 1; }
[[ -n "$ZIP" ]] || { echo "Нужен портативный архив: --$ONLY <zip>" >&2; exit 1; }

if [[ -d /opt/homebrew/opt/openjdk@21 ]]; then
  export JAVA_HOME=/opt/homebrew/opt/openjdk@21
  export PATH="$JAVA_HOME/bin:$PATH"
fi

echo "==> Сборка плагина (buildPlugin)"
(cd "$JB" && ./gradlew buildPlugin --console=plain -q)

PLUGIN_VER="$(grep -m1 'version = "' "$JB/build.gradle.kts" | sed 's/.*version = "\([^"]*\)".*/\1/')"
BASE_ZIP="$JB/build/distributions/harbor-agents-$PLUGIN_VER.zip"
[[ -f "$BASE_ZIP" ]] || { echo "Не найден базовый zip: $BASE_ZIP" >&2; exit 1; }
DESKTOP_VER="$(desktop_version "$REPO")"

mkdir -p "$OUT" "$CACHE"
make_desktop_payload "$ONLY" "$ZIP" "$DESKTOP_VER"

stage="$OUT/stage-$ONLY"
rm -rf "$stage"
mkdir -p "$stage"
unzip -q "$BASE_ZIP" -d "$stage"
cp -R "$PAYLOAD_DIR" "$stage/harbor-agents/payload"

outzip="$OUT/harbor-agents-$PLUGIN_VER-$ONLY.zip"
rm -f "$outzip"
(cd "$stage" && zip -qr "$outzip" harbor-agents)
rm -rf "$stage"
(cd "$OUT" && rm -f SHA256SUMS && shasum -a 256 harbor-agents-*.zip > SHA256SUMS)
echo "==> Готово: $outzip  $(desktop_fsize "$outzip") байт  sha256=$(desktop_sha256 "$outzip")"

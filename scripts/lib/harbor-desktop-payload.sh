#!/usr/bin/env bash
# Общие функции сборки payload Harbor Desktop для плагинов (VS Code / JetBrains).
# Используются:
#   - scripts/build-harbor-desktop-vsix.sh   — per-platform vsix (VS Code);
#   - scripts/build-harbor-desktop-jb-zips.sh — per-platform zip (JetBrains).
#
# Payload — портативный архив приложения из desktop/package-portable.mjs
# (Windows: exe + runtime/, macOS: .app). Установщик не нужен.
# make_desktop_payload кладёт результат в глобальную переменную PAYLOAD_DIR.

desktop_sha256() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

desktop_fsize() { wc -c < "$1" | tr -d ' '; }

# Версия Desktop — из desktop/src-tauri/tauri.conf.json (или аргументом DESKTOP_VERSION)
desktop_version() {
  if [[ -n "${DESKTOP_VERSION:-}" ]]; then
    echo "$DESKTOP_VERSION"
    return
  fi
  local repo="$1"
  node -p "require('$repo/desktop/src-tauri/tauri.conf.json').version"
}

# make_desktop_payload <platform> <portable.zip>
# Копирует zip в $CACHE/payload-<platform>/ и пишет manifest.json
# (desktopVersion/platform/files с sha256 и size). Путь — в $PAYLOAD_DIR.
make_desktop_payload() {
  local platform="$1" src="$2"
  local version="$3"
  [[ -f "$src" ]] || { echo "    Нет файла payload: $src" >&2; exit 1; }
  PAYLOAD_DIR="$CACHE/payload-$platform"
  rm -rf "$PAYLOAD_DIR"
  mkdir -p "$PAYLOAD_DIR"

  local name sz sh
  name="$(basename "$src")"
  cp "$src" "$PAYLOAD_DIR/$name"
  sz="$(desktop_fsize "$PAYLOAD_DIR/$name")"
  sh="$(desktop_sha256 "$PAYLOAD_DIR/$name")"

  cat > "$PAYLOAD_DIR/manifest.json" <<EOF
{
  "desktopVersion": "$version",
  "platform": "$platform",
  "files": [
    { "path": "$name", "sha256": "$sh", "size": $sz }
  ]
}
EOF
}

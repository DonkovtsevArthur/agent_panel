#!/usr/bin/env bash
# Общие функции сборки payload OpenCode Deploy.
# Используются двумя скриптами релиза (docs/opencode-desktop-plugin-research.md, §9):
#   - scripts/build-opencode-plugin-zips.sh — per-platform zip для JetBrains-плагина;
#   - scripts/build-opencode-vscode-vsix.sh  — per-platform vsix для VS Code.
#
# Вызывающий скрипт обязан ДО source задать:
#   CACHE   — каталог кэша артефактов (напр. jetbrains-opencode/build/download)
#   CDN     — базовый URL официального CDN
#   OC_VERSION — пин версии OpenCode (напр. 2.4.0)
# make_payload кладёт результат в глобальную переменную PAYLOAD_DIR.

sha256() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

fsize() { wc -c < "$1" | tr -d ' '; }

fetch_license() { # LICENSE-OPENCODE.txt → $CACHE (MIT, идентичен для всех платформ)
  local url="${LICENSE_URL:-https://raw.githubusercontent.com/anomalyco/opencode/dev/LICENSE}"
  curl -fsSL "$url" -o "$CACHE/LICENSE-OPENCODE.txt"
}

download() { # имя файла на CDN → $CACHE (кэширует)
  local f="$1"
  if [[ -f "$CACHE/$f" ]]; then
    echo "    из кэша: $f"
    return
  fi
  echo "    скачивание $f …"
  curl -fL --retry 3 --retry-delay 2 -o "$CACHE/$f.tmp" "$CDN/$f"
  mv "$CACHE/$f.tmp" "$CACHE/$f"
}

# make_payload <platform> <файлы payload…>
# Копирует файлы в $CACHE/payload-<platform>/ и пишет туда же manifest.json
# (opencodeVersion/platform/files с sha256 и size). Путь — в $PAYLOAD_DIR.
make_payload() {
  local platform="$1"; shift
  PAYLOAD_DIR="$CACHE/payload-$platform"
  rm -rf "$PAYLOAD_DIR"
  mkdir -p "$PAYLOAD_DIR"

  local files_json="" src name sz sh
  for src in "$@"; do
    [[ -f "$src" ]] || { echo "    Нет файла payload: $src" >&2; exit 1; }
    name="$(basename "$src")"
    cp "$src" "$PAYLOAD_DIR/$name"
    sz="$(fsize "$PAYLOAD_DIR/$name")"
    sh="$(sha256 "$PAYLOAD_DIR/$name")"
    [[ -n "$files_json" ]] && files_json+=","
    files_json+=$'\n'"{ \"path\": \"$name\", \"sha256\": \"$sh\", \"size\": $sz }"
  done

  cat > "$PAYLOAD_DIR/manifest.json" <<EOF
{
  "opencodeVersion": "$OC_VERSION",
  "platform": "$platform",
  "files": [$files_json
  ]
}
EOF
}

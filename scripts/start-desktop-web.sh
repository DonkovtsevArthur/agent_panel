#!/bin/bash
# Harbor Desktop в браузере (веб-версия) на 127.0.0.1 в сессии screen.
# Сервер живёт независимо от VS Code / JetBrains: закрытие редактора его не
# останавливает (screen отвязывает процесс от PTY терминала).
#
#   scripts/start-desktop-web.sh [start] [папка проекта] [--port N] [--open]
#   scripts/start-desktop-web.sh status
#   scripts/start-desktop-web.sh url
#   scripts/start-desktop-web.sh stop
#
# Переменные: HARBOR_WEB_PORT (по умолчанию 47800), HARBOR_NODE_BIN,
# HARBOR_WEB_STATE_DIR (по умолчанию ~/.harbor).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SESSION="harbor-desktop-web"
STATE_DIR="${HARBOR_WEB_STATE_DIR:-$HOME/.harbor}"
LOG="$STATE_DIR/desktop-web.log"
URL_FILE="$STATE_DIR/desktop-web.url"
PORT="${HARBOR_WEB_PORT:-47800}"

usage() {
  sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

session_alive() {
  command -v screen >/dev/null 2>&1 || return 1
  local out
  out="$(screen -ls 2>/dev/null || true)"
  grep -q "\.${SESSION}[[:space:]]" <<< "$out"
}

print_url() {
  if [ -s "$URL_FILE" ]; then
    printf '%s\n' "$(cat "$URL_FILE")"
  else
    echo "URL ещё не получен — смотрите лог: $LOG" >&2
    return 1
  fi
}

cmd="${1:-start}"
[ "$#" -gt 0 ] && shift

case "$cmd" in
  start)
    PROJECT="$PWD"
    OPEN=0
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --port) PORT="$2"; shift 2 ;;
        --open) OPEN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) PROJECT="$1"; shift ;;
      esac
    done

    if session_alive; then
      echo "Harbor Desktop (браузер) уже запущен в screen-сессии '$SESSION':"
      print_url
      echo "Остановить: $0 stop"
      exit 0
    fi

    if [ ! -f "$ROOT/out/desktopServer.js" ] || [ ! -f "$ROOT/desktop/dist/index.html" ]; then
      echo "Нет сборки: выполните 'npm run compile' в $ROOT" >&2
      exit 1
    fi

    NODE_BIN="${HARBOR_NODE_BIN:-$(command -v node || true)}"
    if [ -z "$NODE_BIN" ]; then
      echo "node не найден в PATH" >&2
      exit 1
    fi

    mkdir -p "$STATE_DIR"
    : > "$LOG"
    rm -f "$URL_FILE"

    # screen запускает sh -c; переменные передаём через окружение, чтобы не
    # ломаться на путях с пробелами. stdin — PTY screen'а, поэтому выбор папки
    # в UI откроет системный диалог (osascript), а не stdio-протокол плагина.
    export HARBOR_WEB_NODE="$NODE_BIN"
    export HARBOR_WEB_ENTRY="$ROOT/out/desktopServer.js"
    export HARBOR_WEB_RUNTIME="$ROOT/out"
    export HARBOR_WEB_STATIC="$ROOT/desktop/dist"
    export HARBOR_WEB_PROJECT="$PROJECT"
    export HARBOR_WEB_PORT="$PORT"
    export HARBOR_WEB_LOG="$LOG"
    export HARBOR_WEB_DATA_DIR="${HARBOR_WEB_DATA_DIR:-}"
    screen -dmS "$SESSION" /bin/sh -c '
      set -- --runtime-dir "$HARBOR_WEB_RUNTIME" --static-dir "$HARBOR_WEB_STATIC" \
        --project "$HARBOR_WEB_PROJECT" --port "$HARBOR_WEB_PORT"
      if [ -n "$HARBOR_WEB_DATA_DIR" ]; then set -- "$@" --data-dir "$HARBOR_WEB_DATA_DIR"; fi
      exec "$HARBOR_WEB_NODE" "$HARBOR_WEB_ENTRY" "$@" >>"$HARBOR_WEB_LOG" 2>&1'

    URL=""
    for _ in $(seq 1 100); do
      if grep -q '"url"' "$LOG" 2>/dev/null; then
        URL="$(grep '"url"' "$LOG" | tail -1 | sed -E 's/.*"url":"([^"]+)".*/\1/')"
        break
      fi
      if ! session_alive; then break; fi
      sleep 0.2
    done

    if [ -z "$URL" ]; then
      echo "Сервер не стартовал. Лог ($LOG):" >&2
      tail -20 "$LOG" >&2 || true
      exit 1
    fi

    printf '%s' "$URL" > "$URL_FILE"
    chmod 600 "$URL_FILE"
    echo "Harbor Desktop (браузер) запущен на localhost:"
    echo "$URL"
    echo
    echo "  порт:     127.0.0.1:$PORT (только localhost)"
    echo "  проект:   $PROJECT"
    echo "  лог:      $LOG"
    echo "  остановить: $0 stop"
    if [ "$OPEN" = "1" ]; then
      open "$URL"
    fi
    ;;

  status)
    if session_alive; then
      echo "running: screen-сессия '$SESSION'"
      print_url
    else
      echo "stopped"
      exit 1
    fi
    ;;

  url)
    print_url
    ;;

  stop)
    # Порт берём из сохранённого URL (он мог быть задан через --port при старте).
    if [ -s "$URL_FILE" ]; then
      PORT="$(sed -E 's#.*127\.0\.0\.1:([0-9]+).*#\1#' "$URL_FILE")"
    fi
    STOPPED=0
    if session_alive; then
      screen -S "$SESSION" -X quit
      STOPPED=1
    fi
    # screen -X quit не всегда шлёт SIGHUP процессу окна — добиваем слушателя порта.
    LISTENERS="$(lsof -nP -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null || true)"
    if [ -n "$LISTENERS" ]; then
      # shellcheck disable=SC2086
      kill $LISTENERS 2>/dev/null || true
      for _ in 1 2 3 4 5 6 7 8 9 10; do
        [ -z "$(lsof -nP -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null || true)" ] && break
        sleep 0.2
      done
      STOPPED=1
    fi
    rm -f "$URL_FILE"
    if [ "$STOPPED" = "1" ]; then
      echo "Harbor Desktop (браузер) остановлен"
    else
      echo "Уже остановлен"
    fi
    ;;

  -h|--help|help)
    usage
    ;;

  *)
    echo "Неизвестная команда: $cmd" >&2
    usage >&2
    exit 2
    ;;
esac

<#
Harbor Desktop в браузере (веб-версия) на 127.0.0.1 — Windows-запуск.
Сервер стартует скрытым фоновым процессом (Start-Process -WindowStyle Hidden):
у него своё консольное окно, поэтому закрытие VS Code его не останавливает.

  scripts\start-desktop-web.ps1 [start] [папка] [-Port 47800] [-Open]
  scripts\start-desktop-web.ps1 status
  scripts\start-desktop-web.ps1 url
  scripts\start-desktop-web.ps1 stop

Кросс-платформенная обёртка: node scripts/desktop-web.js <команда>
(npm run web:start / web:stop / web:status).
Переменные: HARBOR_WEB_PORT (47800), HARBOR_WEB_STATE_DIR (%USERPROFILE%\.harbor),
HARBOR_NODE_BIN, HARBOR_WEB_DATA_DIR.
#>
param(
  [Parameter(Position = 0)][string]$Command = "start",
  [Parameter(Position = 1)][string]$Project = "",
  [int]$Port = 0,
  [switch]$Open
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$StateDir = if ($env:HARBOR_WEB_STATE_DIR) { $env:HARBOR_WEB_STATE_DIR } else { Join-Path $env:USERPROFILE ".harbor" }
$Log = Join-Path $StateDir "desktop-web.log"
$ErrLog = Join-Path $StateDir "desktop-web.err.log"
$UrlFile = Join-Path $StateDir "desktop-web.url"
$PidFile = Join-Path $StateDir "desktop-web.pid"

if ($Port -le 0) {
  $Port = if ($env:HARBOR_WEB_PORT) { [int]$env:HARBOR_WEB_PORT } else { 47800 }
}

function Get-ServerPid {
  if (-not (Test-Path $PidFile)) { return $null }
  $raw = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  if (-not $raw) { return $null }
  $id = 0
  if (-not [int]::TryParse($raw.Trim(), [ref]$id)) { return $null }
  $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($proc) { return $proc }
  return $null
}

function Show-Url {
  if (Test-Path $UrlFile) {
    $url = (Get-Content $UrlFile -Raw).Trim()
    if ($url) { Write-Output $url; return $true }
  }
  Write-Output "URL ещё не получен — смотрите лог: $Log" | Out-Host
  return $false
}

function Quote-Args([string[]]$Items) {
  $out = @()
  foreach ($item in $Items) {
    if ($item -match '[\s"]') { $out += ('"' + ($item -replace '"', '\"') + '"') } else { $out += $item }
  }
  return $out
}

switch ($Command) {
  "start" {
    $existing = Get-ServerPid
    if ($existing) {
      Write-Output "Harbor Desktop (браузер) уже запущен (PID $($existing.Id)):"
      [void](Show-Url)
      Write-Output "Остановить: $PSCommandPath stop"
      exit 0
    }

    if (-not (Test-Path (Join-Path $Root "out\desktopServer.js")) -or
        -not (Test-Path (Join-Path $Root "desktop\dist\index.html"))) {
      Write-Error "Нет сборки: выполните 'npm run compile' в $Root"
      exit 1
    }

    $Node = if ($env:HARBOR_NODE_BIN) { $env:HARBOR_NODE_BIN } else { (Get-Command node -ErrorAction Stop).Source }
    if (-not $Project) { $Project = (Get-Location).Path }

    New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
    Remove-Item -Force -ErrorAction SilentlyContinue $Log, $ErrLog, $UrlFile, $PidFile

    $ServerArgs = @(
      (Join-Path $Root "out\desktopServer.js"),
      "--runtime-dir", (Join-Path $Root "out"),
      "--static-dir", (Join-Path $Root "desktop\dist"),
      "--project", $Project,
      "--port", "$Port",
      "--pick-folder", "native"
    )
    if ($env:HARBOR_WEB_DATA_DIR) { $ServerArgs += @("--data-dir", $env:HARBOR_WEB_DATA_DIR) }

    $proc = Start-Process -FilePath $Node `
      -ArgumentList (Quote-Args $ServerArgs) `
      -WindowStyle Hidden `
      -RedirectStandardOutput $Log `
      -RedirectStandardError $ErrLog `
      -PassThru
    Set-Content -Path $PidFile -Value $proc.Id -NoNewline

    $url = ""
    for ($i = 0; $i -lt 100; $i++) {
      if (Test-Path $Log) {
        $text = Get-Content $Log -Raw -ErrorAction SilentlyContinue
        if ($text -match '"url":"([^"]+)"') {
          $url = $Matches[1]
          break
        }
      }
      if ($proc.HasExited) { break }
      Start-Sleep -Milliseconds 200
    }

    if (-not $url) {
      Write-Output "Сервер не стартовал. Лог ($Log):"
      if (Test-Path $Log) { Get-Content $Log -Tail 20 | Out-Host }
      if (Test-Path $ErrLog) { Get-Content $ErrLog -Tail 20 | Out-Host }
      if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
      Remove-Item -Force -ErrorAction SilentlyContinue $PidFile
      exit 1
    }

    Set-Content -Path $UrlFile -Value $url -NoNewline
    Write-Output "Harbor Desktop (браузер) запущен на localhost:"
    Write-Output $url
    Write-Output ""
    Write-Output "  порт:     127.0.0.1:$Port (только localhost)"
    Write-Output "  проект:   $Project"
    Write-Output "  PID:      $($proc.Id)"
    Write-Output "  лог:      $Log"
    Write-Output "  остановить: $PSCommandPath stop"
    if ($Open) { Start-Process $url }
    exit 0
  }

  "status" {
    $existing = Get-ServerPid
    if ($existing) {
      Write-Output "running: PID $($existing.Id)"
      [void](Show-Url)
      exit 0
    }
    Write-Output "stopped"
    exit 1
  }

  "url" {
    if (Show-Url) { exit 0 } else { exit 1 }
  }

  "stop" {
    $stopped = $false
    $existing = Get-ServerPid
    if ($existing) {
      # /T — вместе с дочерними процессами (sidecar).
      & taskkill.exe /PID $existing.Id /T /F | Out-Null
      $stopped = $true
    }
    Remove-Item -Force -ErrorAction SilentlyContinue $UrlFile, $PidFile
    if ($stopped) { Write-Output "Harbor Desktop (браузер) остановлен" } else { Write-Output "Уже остановлен" }
    exit 0
  }

  default {
    Write-Output "Использование: $PSCommandPath [start|status|url|stop] [папка] [-Port N] [-Open]"
    exit 2
  }
}

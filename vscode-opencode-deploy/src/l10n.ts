import * as fs from 'fs';
import * as path from 'path';

/**
 * Локализация (фаза 5, ru/en) — порт L10n.kt из jetbrains-opencode.
 *
 * Строки лежат в package.nls.json (en, база) и package.nls.ru.json (ru);
 * файлы те же, что VS Code использует для `%ключей%` в package.json —
 * один набор ключей на обе цели. Модуль не зависит от `vscode`:
 * работает в плагине и в node:test.
 */

const EXT_ROOT = path.join(__dirname, '..');

let base: Record<string, string> = {};
let localized: Record<string, string> = {};

function loadJson(file: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, string>;
    }
  } catch {
    // dev-сборка без nls-файлов или битый JSON — работаем на базовом наборе
  }
  return {};
}

/**
 * Выбор локали: явный аргумент → VSCODE_NLS_CONFIG (его выставляет
 * VS Code при старте) → en.
 */
export function initL10n(language?: string): string {
  let lang = language;
  if (!lang) {
    try {
      const cfg = JSON.parse(process.env.VSCODE_NLS_CONFIG ?? '{}') as { locale?: string };
      lang = cfg.locale;
    } catch {
      lang = undefined;
    }
  }
  const effective = (lang ?? 'en').toLowerCase().startsWith('ru') ? 'ru' : 'en';
  base = loadJson(path.join(EXT_ROOT, 'package.nls.json'));
  localized =
    effective === 'ru' ? loadJson(path.join(EXT_ROOT, 'package.nls.ru.json')) : {};
  return effective;
}

/**
 * Строка по ключу с подстановкой MessageFormat-плейсхолдеров `{0}`, `{1}`
 * (как MessageFormat.format в L10n.kt). Неизвестный ключ возвращается как есть.
 */
export function m(key: string, ...params: unknown[]): string {
  if (Object.keys(base).length === 0 && Object.keys(localized).length === 0) {
    initL10n();
  }
  const pattern = localized[key] ?? base[key] ?? key;
  if (params.length === 0) return pattern;
  return pattern.replace(/\{(\d+)\}/g, (match, idx: string) => {
    const value = params[Number(idx)];
    return value === undefined ? match : String(value);
  });
}

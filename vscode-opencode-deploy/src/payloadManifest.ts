import * as fs from 'fs';
import * as path from 'path';

/** Один файл payload в manifest.json (sha256 — для проверки при деплое, фаза 2). */
export interface PayloadFile {
  path: string;
  sha256?: string | null;
  size?: number | null;
}

/**
 * manifest.json внутри vsix (`payload/manifest.json`) — порт PayloadManifest.kt.
 * Описывает, какая версия OpenCode и для какой платформы собран этот дистрибутив.
 */
export interface PayloadManifest {
  opencodeVersion: string;
  platform: string;
  files: PayloadFile[];
}

/** Путь manifest.json относительно каталога расширения. */
export const MANIFEST_RELATIVE = path.join('payload', 'manifest.json');

/** mac-arm64 / mac-x64 / win-x64 / win-arm64 / linux-x64 / linux-arm64. */
export function currentPlatform(): string {
  const os =
    process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `${os}-${arch}`;
}

export function matchesCurrentPlatform(manifest: PayloadManifest): boolean {
  return manifest.platform === currentPlatform();
}

export function payloadRoot(extensionPath: string): string {
  return path.join(extensionPath, 'payload');
}

/**
 * Чтение manifest из каталога расширения.
 * null — payload отсутствует (dev-сборка) или manifest не читается.
 */
export function loadManifest(extensionPath: string): PayloadManifest | null {
  const file = path.join(extensionPath, MANIFEST_RELATIVE);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<PayloadManifest>;
    if (
      typeof parsed.opencodeVersion === 'string' &&
      typeof parsed.platform === 'string' &&
      Array.isArray(parsed.files)
    ) {
      return {
        opencodeVersion: parsed.opencodeVersion,
        platform: parsed.platform,
        files: parsed.files,
      };
    }
    return null;
  } catch {
    return null;
  }
}

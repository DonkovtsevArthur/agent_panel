/**
 * Sound notification preferences (panel-side settings, stored per workspace).
 *
 * The on/off switch still lives in the Harbor `agentPanel.soundNotifications.enabled`
 * setting; everything about which cue plays, its volume, custom files and quiet
 * hours is stored next to the panel's workspace state (VS Code `workspaceState`,
 * headless/JetBrains settings file) and shipped to the webview in the settings
 * payload as `soundNotificationsPrefs`.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export type SoundPreset =
  | "chime"
  | "bell"
  | "soft"
  | "low"
  | "buzz"
  | "none"
  | "custom";

export const SOUND_PRESET_IDS: readonly SoundPreset[] = [
  "chime",
  "bell",
  "soft",
  "low",
  "buzz",
  "none",
  "custom",
];

export type SoundPrefs = {
  successSound: SoundPreset;
  errorSound: SoundPreset;
  successPath: string;
  errorPath: string;
  /** 0..100 */
  volume: number;
  quietHoursEnabled: boolean;
  /** HH:MM (24h), local time. */
  quietStart: string;
  quietEnd: string;
};

export const DEFAULT_SOUND_PREFS: SoundPrefs = {
  successSound: "chime",
  errorSound: "low",
  successPath: "",
  errorPath: "",
  volume: 80,
  quietHoursEnabled: false,
  quietStart: "22:00",
  quietEnd: "08:00",
};

/** workspaceState key used by the VS Code provider. */
export const SOUND_PREFS_WORKSPACE_KEY = "agentPanel.soundPrefs";

/** Key inside the headless/JetBrains settings file. */
export const SOUND_PREFS_SETTINGS_KEY = "soundNotificationsPrefs";

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function normalizePreset(value: unknown, fallback: SoundPreset): SoundPreset {
  const s = String(value ?? "").trim().toLowerCase();
  return (SOUND_PRESET_IDS as readonly string[]).includes(s)
    ? (s as SoundPreset)
    : fallback;
}

function normalizePath(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 1024) : "";
}

function normalizeTime(value: unknown, fallback: string): string {
  const s = String(value ?? "").trim();
  return HHMM_RE.test(s) ? s : fallback;
}

function normalizeVolume(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) {
    return DEFAULT_SOUND_PREFS.volume;
  }
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** Coerce an untrusted object into a complete, valid preferences record. */
export function sanitizeSoundPrefs(raw: unknown): SoundPrefs {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    successSound: normalizePreset(
      src.successSound,
      DEFAULT_SOUND_PREFS.successSound
    ),
    errorSound: normalizePreset(src.errorSound, DEFAULT_SOUND_PREFS.errorSound),
    successPath: normalizePath(src.successPath),
    errorPath: normalizePath(src.errorPath),
    volume: normalizeVolume(src.volume),
    quietHoursEnabled: src.quietHoursEnabled === true,
    quietStart: normalizeTime(src.quietStart, DEFAULT_SOUND_PREFS.quietStart),
    quietEnd: normalizeTime(src.quietEnd, DEFAULT_SOUND_PREFS.quietEnd),
  };
}

/** Extensions the host will read for a custom notification sound. */
export const SOUND_FILE_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".opus": "audio/ogg",
  ".webm": "audio/webm",
};

export const MAX_SOUND_FILE_BYTES = 4 * 1024 * 1024;

/** Resolve `~` and return the MIME type for a supported audio file, or null. */
export function resolveSoundFile(
  rawPath: string
): { filePath: string; mime: string } | null {
  const trimmed = String(rawPath || "").trim();
  if (!trimmed) {
    return null;
  }
  const expanded = trimmed.startsWith("~")
    ? path.join(os.homedir(), trimmed.slice(1))
    : trimmed;
  const filePath = path.resolve(expanded);
  const mime = SOUND_FILE_MIME[path.extname(filePath).toLowerCase()];
  if (!mime) {
    return null;
  }
  return { filePath, mime };
}

/**
 * Read a custom sound file into a data URL for the webview.
 * Only audio extensions are served, and only up to MAX_SOUND_FILE_BYTES.
 */
export async function readSoundFileDataUrl(
  rawPath: string
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  const resolved = resolveSoundFile(rawPath);
  if (!resolved) {
    return { ok: false, error: "Unsupported audio file" };
  }
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(resolved.filePath);
  } catch {
    return { ok: false, error: "File not found" };
  }
  if (!stat.isFile()) {
    return { ok: false, error: "Not a file" };
  }
  if (stat.size > MAX_SOUND_FILE_BYTES) {
    return { ok: false, error: "File is too large" };
  }
  try {
    const bytes = await fs.promises.readFile(resolved.filePath);
    return {
      ok: true,
      dataUrl: `data:${resolved.mime};base64,${bytes.toString("base64")}`,
    };
  } catch {
    return { ok: false, error: "Cannot read file" };
  }
}

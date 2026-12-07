/**
 * Values of plugin-contributed settings pages (`contributes.settings`).
 *
 * A plain JSON store next to the enable/disable state, shared by the VS Code
 * host and the JetBrains sidecar:
 *   `~/.harbor/plugins-settings.json`
 *   `{ "<plugin-name>": { "<field-id>": value } }`
 *
 * Secrets are stored here too (the file stays on the machine, like MCP env);
 * the UI masks them and payloads never echo them back.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const SETTINGS_FILE = path.join(os.homedir(), ".harbor", "plugins-settings.json");

export function pluginSettingsFilePath(): string {
  return SETTINGS_FILE;
}

type SettingsValues = Record<string, unknown>;

function readAll(): Record<string, SettingsValues> {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {};
    }
    const out: Record<string, SettingsValues> = {};
    for (const [name, values] of Object.entries(
      raw as Record<string, unknown>
    )) {
      if (values && typeof values === "object" && !Array.isArray(values)) {
        out[name] = values as SettingsValues;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, SettingsValues>): void {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(
      SETTINGS_FILE,
      `${JSON.stringify(all, null, 2)}\n`,
      "utf8"
    );
  } catch {
    /* the store stays in-memory for this call */
  }
}

/** Saved values for one plugin (missing plugin → `{}`). */
export function readPluginSettings(name: string): SettingsValues {
  const key = String(name || "").trim();
  if (!key) {
    return {};
  }
  return { ...readAll()[key] };
}

/** Merge `values` into the plugin's saved settings; returns the new values. */
export function writePluginSettings(
  name: string,
  values: SettingsValues
): SettingsValues {
  const key = String(name || "").trim();
  if (!key || !values || typeof values !== "object" || Array.isArray(values)) {
    return readPluginSettings(key);
  }
  const all = readAll();
  all[key] = { ...(all[key] || {}), ...values };
  writeAll(all);
  return { ...all[key] };
}

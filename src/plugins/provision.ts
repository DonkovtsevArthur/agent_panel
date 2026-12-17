/**
 * Materialize a plugin's `provisionSettings: true` provider + its models into
 * the host's saved settings (VS Code `agentPanel.providers/models` or the
 * headless `~/.harbor/settings.json`).
 *
 * Ordinary plugin contributions stay read-only and re-merge from the manifest
 * on every read. A provisioned provider is different: installing the plugin
 * writes the provider row (with its own stable id, e.g. `davinci`) and its
 * model rows (with `providerId` = that id) into settings, so the provider card
 * shows the models immediately and later saves/updates keep the link intact.
 *
 * Provisioning is idempotent and safe to run on every activation/install:
 *   - a missing provider/model row is added;
 *   - managed provider fields are refreshed from the manifest;
 *   - a saved model with the plugin's id but the wrong provider (stale copy
 *     from an older install) is re-pointed at the plugin provider;
 *   - same-provider user rows are left untouched (favorites, enabled state,
 *     context/output overrides survive).
 */
import * as fs from "fs";
import * as path from "path";

import { writeJsonFileSync } from "../atomicJsonFile";
import { pluginModels, pluginProviders } from "./loader";
import type {
  PluginModelContribution,
  PluginProviderContribution,
} from "./manifest";

type Row = Record<string, unknown>;

export interface ProvisionPluginSettingsResult {
  providers: Row[];
  models: Row[];
  changed: boolean;
  providersChanged: boolean;
  modelsChanged: boolean;
}

function copyRows(raw: unknown): Row[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(
      (row): row is Row =>
        Boolean(row) && typeof row === "object" && !Array.isArray(row)
    )
    .map((row) => ({ ...row }));
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function providerPatch(row: PluginProviderContribution): Row {
  const patch: Row = {
    id: row.id,
    baseUrl: row.baseUrl,
  };
  if (row.name) {
    patch.name = row.name;
  }
  if (row.statusUrl) {
    patch.statusUrl = row.statusUrl;
  }
  if (typeof row.promptCache === "boolean") {
    patch.promptCache = row.promptCache;
  }
  if (row.protocol) {
    patch.protocol = row.protocol;
  }
  return patch;
}

function modelSeedRow(row: PluginModelContribution): Row {
  const seed: Row = {
    id: row.id,
    label: row.label || row.id,
    providerId: row.providerId,
    enabled: row.enabled !== false,
  };
  if (row.apiModelId) {
    seed.apiModelId = row.apiModelId;
  }
  if (row.contextWindow) {
    seed.contextWindow = row.contextWindow;
  }
  if (row.maxOutputTokens) {
    seed.maxOutputTokens = row.maxOutputTokens;
  }
  if (typeof row.supportsVision === "boolean") {
    seed.supportsVision = row.supportsVision;
  }
  return seed;
}

function applyPatch(target: Row, patch: Row): boolean {
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (!sameValue(target[key], value)) {
      target[key] = value;
      changed = true;
    }
  }
  return changed;
}

/** Pure provisioning over raw saved settings arrays. */
export function provisionPluginSettings(
  existingProviders: unknown,
  existingModels: unknown,
  providerRows: readonly (PluginProviderContribution & {
    provisionSettings?: boolean;
  })[],
  modelRows: readonly PluginModelContribution[]
): ProvisionPluginSettingsResult {
  const providers = copyRows(existingProviders);
  const models = copyRows(existingModels);
  let providersChanged = false;
  let modelsChanged = false;

  const provisioned = providerRows.filter(
    (row) => row.provisionSettings === true
  );
  const provisionedIds = new Set(provisioned.map((row) => row.id));

  for (const pluginProvider of provisioned) {
    const patch = providerPatch(pluginProvider);
    const existing = providers.find((row) => row.id === pluginProvider.id);
    if (existing) {
      if (applyPatch(existing, patch)) {
        providersChanged = true;
      }
    } else {
      providers.push(patch);
      providersChanged = true;
    }
  }

  if (provisionedIds.size) {
    for (const pluginModel of modelRows) {
      if (!provisionedIds.has(pluginModel.providerId)) {
        continue;
      }
      const existing = models.find((row) => row.id === pluginModel.id);
      if (!existing) {
        models.push(modelSeedRow(pluginModel));
        modelsChanged = true;
        continue;
      }
      // Old installs could save a plugin model with providerId "default" (or
      // another provider). Re-point it at the plugin's own id, keeping the
      // user's enabled/favorite/limit overrides.
      if (String(existing.providerId || "") !== pluginModel.providerId) {
        existing.providerId = pluginModel.providerId;
        if (!existing.apiModelId && pluginModel.apiModelId) {
          existing.apiModelId = pluginModel.apiModelId;
        }
        if (!existing.label) {
          existing.label = pluginModel.label || pluginModel.id;
        }
        modelsChanged = true;
      }
    }
  }

  return {
    providers,
    models,
    changed: providersChanged || modelsChanged,
    providersChanged,
    modelsChanged,
  };
}

/**
 * Provision enabled plugins' settings into a JSON settings file (headless /
 * WebStorm `~/.harbor/settings.json`). Updates both the flat keys and the
 * `agentPanel` mirror so every host read path sees the same rows.
 */
export function provisionPluginSettingsFile(
  settingsPath: string,
  cwd: string
): boolean {
  try {
    let settings: Row = {};
    if (fs.existsSync(settingsPath)) {
      const raw = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as unknown;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return false;
      }
      settings = raw as Row;
    }
    const agentPanel =
      settings.agentPanel &&
      typeof settings.agentPanel === "object" &&
      !Array.isArray(settings.agentPanel)
        ? (settings.agentPanel as Row)
        : undefined;
    const providersSource = Array.isArray(agentPanel?.providers)
      ? agentPanel!.providers
      : settings.providers;
    const modelsSource = Array.isArray(agentPanel?.models)
      ? agentPanel!.models
      : settings.models;
    const result = provisionPluginSettings(
      providersSource,
      modelsSource,
      pluginProviders(cwd, { force: true }),
      pluginModels(cwd, { force: true })
    );
    if (!result.changed) {
      return false;
    }
    if (result.providersChanged) {
      settings.providers = result.providers;
    }
    if (result.modelsChanged) {
      settings.models = result.models;
    }
    if (agentPanel) {
      settings.agentPanel = {
        ...agentPanel,
        ...(result.providersChanged ? { providers: result.providers } : {}),
        ...(result.modelsChanged ? { models: result.models } : {}),
      };
    }
    // FR-PLG-02: tmp + rename with retries (same resilience as every other
    // writer of this file) and a fresh settings file is private (`0600`).
    writeJsonFileSync(settingsPath, settings, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

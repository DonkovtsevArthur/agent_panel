import { execFile } from "child_process";
import * as fs from "fs/promises";
import * as path from "path";
import { promisify } from "util";
import * as vscode from "vscode";
import {
  getConfig,
  getEnabledModels,
  resolveApiModelId,
  resolveModelEndpoint,
  resolveModelSupportsReasoningEffort,
} from "./config";
import { endpointHasUsableKey } from "./providerAuth";
import {
  defaultCommitMessagePromptForLanguage,
  isBuiltinCommitMessagePrompt,
  resolveUiLanguage,
} from "./i18n";
import { getOpenAICompatibleClient } from "./openaiClient";
import type { ChatCompletionRequest } from "./openaiTypes";
import {
  capWorkspaceRuleText,
  DEFAULT_WORKSPACE_RULE_CHAR_CAP,
  findLinkedCommitRulePaths,
  readWorkspaceRuleFile,
} from "./workspaceRules";

const execFileAsync = promisify(execFile);

const MAX_DIFF_CHARS = 90_000;
const COMMIT_DOC_RULE_CHAR_CAP = 32_000;

/** Сообщение, которое отклонил commit-msg хук, и вывод хука — для повторной генерации. */
export type CommitMessageRejection = {
  message: string;
  output: string;
};

/** Thrown when Settings → Commit messages has no usable model selected. */
export class CommitMessageModelNotConfiguredError extends Error {
  readonly code = "COMMIT_MESSAGE_MODEL_NOT_CONFIGURED" as const;

  constructor(message: string) {
    super(message);
    this.name = "CommitMessageModelNotConfiguredError";
  }
}

export function isCommitMessageModelNotConfiguredError(
  error: unknown
): error is CommitMessageModelNotConfiguredError {
  return (
    error instanceof CommitMessageModelNotConfiguredError ||
    (error instanceof Error &&
      (error as { code?: unknown }).code ===
        "COMMIT_MESSAGE_MODEL_NOT_CONFIGURED")
  );
}

const COMMIT_RULE_CANDIDATES = [
  ".cursor/rules/commit.mdc",
  ".cursor/rules/commit-message.mdc",
  ".cursor/rules/git-commit.mdc",
  ".cursor/rules/committing-changes.mdc",
  ".cursor/rules/commit.md",
  ".cursor/rules/commit-message.md",
  ".cursorrules",
  "AGENTS.md",
  "COMMIT.md",
  "COMMIT_MESSAGE.md",
  "docs/commit.md",
  "docs/commit-message.md",
  ".gitmessage",
];

const RULE_HINT =
  /commit\s*message|сообщен\w*\s+коммит|git\s+commit|conventional\s+commits|generate commit/i;

function capCommitRuleText(sourcePath: string, text: string): string {
  const isDocumentRule =
    /(^|\/)AGENTS\.md$/i.test(sourcePath) || /\.md$/i.test(sourcePath);
  return capWorkspaceRuleText(
    text,
    isDocumentRule ? COMMIT_DOC_RULE_CHAR_CAP : DEFAULT_WORKSPACE_RULE_CHAR_CAP
  );
}

type GitRepository = {
  rootUri: vscode.Uri;
  inputBox: { value: string };
};

type GitAPI = {
  repositories: GitRepository[];
  getRepository?: (uri: vscode.Uri) => GitRepository | null;
};

async function getGitApi(): Promise<GitAPI | undefined> {
  const ext = vscode.extensions.getExtension("vscode.git");
  if (!ext) {
    return undefined;
  }
  const exports = ext.isActive ? ext.exports : await ext.activate();
  return exports?.getAPI?.(1) as GitAPI | undefined;
}

function asUri(value: unknown): vscode.Uri | undefined {
  if (!value) {
    return undefined;
  }
  if (value instanceof vscode.Uri) {
    return value;
  }
  if (typeof value === "object") {
    const obj = value as {
      rootUri?: vscode.Uri;
      uri?: vscode.Uri;
      repositoryRoot?: string;
    };
    if (obj.rootUri instanceof vscode.Uri) {
      return obj.rootUri;
    }
    if (obj.uri instanceof vscode.Uri) {
      return obj.uri;
    }
    if (typeof obj.repositoryRoot === "string" && obj.repositoryRoot) {
      return vscode.Uri.file(obj.repositoryRoot);
    }
  }
  if (typeof value === "string" && value) {
    try {
      return vscode.Uri.parse(value);
    } catch {
      return vscode.Uri.file(value);
    }
  }
  return undefined;
}

function resolveActiveRepository(
  api: GitAPI,
  preferredUri?: vscode.Uri
): GitRepository | undefined {
  const repos = api.repositories || [];
  if (!repos.length) {
    return undefined;
  }

  const candidates = [
    preferredUri,
    vscode.window.activeTextEditor?.document.uri,
    vscode.workspace.workspaceFolders?.[0]?.uri,
  ].filter(Boolean) as vscode.Uri[];

  if (typeof api.getRepository === "function") {
    for (const uri of candidates) {
      const matched = api.getRepository(uri);
      if (matched) {
        return matched;
      }
    }
  }

  for (const uri of candidates) {
    const hit = repos.find((repo) => {
      const root = repo.rootUri.fsPath.replace(/\/+$/, "");
      const target = uri.fsPath;
      return target === root || target.startsWith(`${root}${path.sep}`);
    });
    if (hit) {
      return hit;
    }
  }

  return repos[0];
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer: 8 * 1024 * 1024,
    timeout: 20_000,
    windowsHide: true,
  });
  return String(stdout || "");
}

/** Resolve repo root when cwd is a subdirectory (Rider solution folder, etc.). */
export async function resolveGitRoot(cwd: string): Promise<string> {
  const base = String(cwd || "").trim();
  if (!base) {
    return base;
  }
  try {
    const top = (await runGit(base, ["rev-parse", "--show-toplevel"])).trim();
    return top || base;
  } catch {
    return base;
  }
}

function truncateDiff(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_DIFF_CHARS) {
    return { text, truncated: false };
  }
  return {
    text: `${text.slice(0, MAX_DIFF_CHARS)}\n\n[diff truncated]`,
    truncated: true,
  };
}

function normalizeRelPaths(paths: string[] = []): string[] {
  return [
    ...new Set(
      paths
        .map((p) =>
          String(p || "")
            .trim()
            .replace(/^\.\//, "")
            .replace(/^\/+/, "")
            .replace(/\\/g, "/")
        )
        .filter(Boolean)
    ),
  ];
}

async function collectCommitDiffAt(
  cwd: string,
  scoped: string[]
): Promise<{ diff: string; source: "staged" | "unstaged" } | undefined> {
  const pathArgs = scoped.length ? (["--", ...scoped] as string[]) : [];
  const staged = (await runGit(cwd, ["diff", "--cached", ...pathArgs])).trim();
  if (staged) {
    const { text } = truncateDiff(staged);
    return { diff: text, source: "staged" };
  }

  const unstaged = (await runGit(cwd, ["diff", ...pathArgs])).trim();
  const status = (
    await runGit(cwd, [
      "status",
      "--porcelain",
      "--untracked-files=normal",
      ...pathArgs,
    ])
  ).trim();
  if (!unstaged && !status) {
    return undefined;
  }

  const parts: string[] = [];
  if (status) {
    parts.push(`# git status --porcelain\n${status}`);
  }
  if (unstaged) {
    parts.push(`# git diff\n${unstaged}`);
  }
  const { text } = truncateDiff(parts.join("\n\n"));
  return { diff: text, source: "unstaged" };
}

/** Собрать staged diff, иначе unstaged + status. Опционально — только по путям. */
export async function collectCommitDiff(
  cwd: string,
  paths: string[] = []
): Promise<{ diff: string; source: "staged" | "unstaged" } | undefined> {
  const scoped = normalizeRelPaths(paths);
  try {
    const root = await resolveGitRoot(cwd);
    const hit = await collectCommitDiffAt(root, scoped);
    // IDE may pass paths that do not match git (wrong root / casing). Retry full tree.
    if (!hit && scoped.length) {
      return collectCommitDiffAt(root, []);
    }
    return hit;
  } catch {
    return undefined;
  }
}

function cleanCommitMessage(raw: string): string {
  let text = String(raw || "").trim();
  if (!text) {
    return "";
  }
  if (text.startsWith("```")) {
    text = text.replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "").trim();
  }
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  // Иногда модели добавляют заголовок
  text = text.replace(/^(commit message|сообщение коммита)\s*:\s*/i, "").trim();
  // Conventional commit — одна строка; берём первую непустую
  const firstLine = text.split("\n").find((l) => l.trim().length > 0);
  return (firstLine || text).trim();
}

/** Текст из content ответа (string или массив parts с text). */
function extractContentText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text?: unknown }).text || "")
          : ""
      )
      .join("");
  }
  return "";
}

const CONVENTIONAL_COMMIT_LINE =
  /^(?:feat|fix|docs|style|refactor|test|chore|perf|build|ci|revert)(?:\([^)\n]+\))?!?:\s+\S.{0,150}$/i;

/**
 * Последний conventional-commit-подобный рядок из reasoning_content —
 * последний шанс, когда модель ушла в thinking и не вернула content.
 */
function extractCommitMessageFromReasoning(reasoning: string): string {
  const lines = String(reasoning || "").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
      .trim()
      .replace(/^[-*>"'`\s]+/, "")
      .replace(/["'`.]+$/, "")
      .replace(/\*\*/g, "")
      .trim();
    if (CONVENTIONAL_COMMIT_LINE.test(line)) {
      return line;
    }
  }
  return "";
}

async function findCommitRuleInCursorRules(
  root: string
): Promise<string | undefined> {
  const rulesDir = path.join(root, ".cursor", "rules");
  let entries: string[] = [];
  try {
    entries = await fs.readdir(rulesDir);
  } catch {
    return undefined;
  }

  const files = entries
    .filter((name) => /\.(mdc|md|txt)$/i.test(name))
    .sort((a, b) => a.localeCompare(b));

  const byName = files.filter((name) =>
    /commit|git.?message|committing/i.test(name)
  );
  for (const name of byName) {
    const body = await readWorkspaceRuleFile(path.join(rulesDir, name));
    if (body) {
      return capCommitRuleText(name, body);
    }
  }

  for (const name of files) {
    const body = await readWorkspaceRuleFile(path.join(rulesDir, name));
    if (body && RULE_HINT.test(body)) {
      return capCommitRuleText(name, body);
    }
  }
  return undefined;
}

async function findGitCommitTemplate(cwd: string): Promise<string | undefined> {
  try {
    const template = (
      await runGit(cwd, ["config", "--get", "commit.template"])
    ).trim();
    if (!template) {
      return undefined;
    }
    const resolved = path.isAbsolute(template)
      ? template
      : path.join(cwd, template);
    const body = await readWorkspaceRuleFile(resolved);
    return body ? capCommitRuleText(resolved, body) : undefined;
  } catch {
    return undefined;
  }
}

async function readLinkedCommitRule(
  root: string,
  fromRel: string,
  body: string
): Promise<string | undefined> {
  const rootResolved = path.resolve(root);
  for (const target of findLinkedCommitRulePaths(body)) {
    const resolved = path.resolve(root, path.dirname(fromRel), target);
    if (
      resolved !== rootResolved &&
      !resolved.startsWith(rootResolved + path.sep)
    ) {
      continue;
    }
    const linkedBody = await readWorkspaceRuleFile(resolved);
    if (linkedBody) {
      return capCommitRuleText(path.relative(root, resolved), linkedBody);
    }
  }
  return undefined;
}

/** Правило коммитов из проекта, если есть; иначе undefined → дефолтный промпт. */
export async function loadProjectCommitRule(
  root: string
): Promise<string | undefined> {
  for (const rel of COMMIT_RULE_CANDIDATES) {
    const body = await readWorkspaceRuleFile(path.join(root, rel));
    if (!body) {
      continue;
    }
    const isIndexDoc = /(^|\/)(AGENTS\.md|\.cursorrules)$/i.test(rel);
    if (isIndexDoc) {
      // AGENTS.md часто только ссылается на отдельный файл правил коммитов —
      // берём сам файл (docs/agents/commits.md и т.п.), а не оглавление.
      const linked = await readLinkedCommitRule(root, rel, body);
      if (linked) {
        return linked;
      }
    }
    // AGENTS.md / .cursorrules берём только если там есть секция про коммиты
    if (isIndexDoc && !RULE_HINT.test(body)) {
      continue;
    }
    return capCommitRuleText(rel, body);
  }

  const fromRules = await findCommitRuleInCursorRules(root);
  if (fromRules) {
    return fromRules;
  }

  const fromTemplate = await findGitCommitTemplate(root);
  if (fromTemplate) {
    return fromTemplate;
  }

  return undefined;
}

function buildPrompts(
  lang: "en" | "ru",
  diff: string,
  source: "staged" | "unstaged",
  instruction?: string,
  rejection?: CommitMessageRejection
): { system: string; user: string } {
  const built = buildBasePrompts(lang, diff, source, instruction);
  if (!rejection) {
    return built;
  }
  const hookOutput = rejection.output.trim().slice(-2000);
  const tail =
    lang === "ru"
      ? `\n\nПредыдущее сообщение отклонил git-хук репозитория:\n${rejection.message}\n\nВывод хука:\n${hookOutput}\n\nНапиши новое сообщение, которое проходит эти правила (особенно по длине первой строки).`
      : `\n\nThe repository git hook rejected the previous message:\n${rejection.message}\n\nHook output:\n${hookOutput}\n\nWrite a new message that passes these rules (especially the first-line length).`;
  return { system: built.system, user: built.user + tail };
}

function buildBasePrompts(
  lang: "en" | "ru",
  diff: string,
  source: "staged" | "unstaged",
  instruction?: string
): { system: string; user: string } {
  const baseSystem =
    lang === "ru"
      ? "Ты помогаешь писать сообщения git-коммитов. Используй формат: <тип>(<область>): <описание> — одно краткое предложение на русском. Первая строка — не длиннее 72 символов (хуки репозиториев часто отклоняют длинные заголовки): не перечисляй всё подряд, назови главное. Типы: feat/fix/docs/style/refactor/test/chore/perf. Ответь ТОЛЬКО текстом сообщения — без кавычек, без markdown, без префикса."
      : "You write git commit messages. Use the format: <type>(<scope>): <description> — one concise sentence. Keep the first line within 72 characters (repository hooks often reject longer headers): name the main change, do not list everything. Types: feat/fix/docs/style/refactor/test/chore/perf. Reply with the commit message text only — no quotes, no markdown, no prefix.";

  const outputOnlyTail =
    lang === "ru"
      ? "Отвечай ТОЛЬКО текстом сообщения коммита — без кавычек, без markdown, без префикса «Commit message:» или «Сообщение коммита:»"
      : "Reply with the commit message text only — no quotes, no markdown, no 'Commit message:' prefix";
  const system = instruction
    ? `${instruction}\n\n${baseSystem}\n${outputOnlyTail}`
    : `${baseSystem}\n${outputOnlyTail}`;

  if (lang === "ru") {
    return {
      system,
      user:
        source === "staged"
          ? `Сгенерируй сообщение коммита по staged diff:\n\n${diff}`
          : `Сгенерируй сообщение коммита по незакоммиченным изменениям (staged пуст):\n\n${diff}`,
    };
  }
  return {
    system,
    user:
      source === "staged"
        ? `Generate a commit message for this staged diff:\n\n${diff}`
        : `Generate a commit message for these uncommitted changes (nothing staged):\n\n${diff}`,
  };
}

/** Fallback, если модель недоступна. */
export function fallbackCommitMessage(
  paths: string[],
  lang: "en" | "ru" = "en"
): string {
  const list = normalizeRelPaths(paths);
  if (!list.length) {
    return lang === "ru" ? "chore: обновить изменения" : "chore: update changes";
  }
  if (list.length === 1) {
    return lang === "ru"
      ? `chore: обновить ${list[0]}`
      : `chore: update ${list[0]}`;
  }
  if (list.length <= 3) {
    const names = list.map((p) => path.basename(p)).join(", ");
    return lang === "ru"
      ? `chore: обновить ${names}`
      : `chore: update ${names}`;
  }
  return lang === "ru"
    ? `chore: обновить ${list.length} файлов`
    : `chore: update ${list.length} files`;
}

/**
 * Сгенерировать текст сообщения коммита по diff.
 * Без UI — для SCM-команды и детерминированного commit/push из панели.
 * Бросает ошибку с текстом последней неудачи, если все выбранные модели
 * упали или вернули пустой ответ (caller решает: показать или fallback).
 */
export async function composeCommitMessageText(
  cwd: string,
  collected?: { diff: string; source: "staged" | "unstaged" },
  signal?: AbortSignal,
  paths: string[] = [],
  rejection?: CommitMessageRejection
): Promise<string> {
  const data = collected ?? (await collectCommitDiff(cwd, paths));
  if (!data) {
    return "";
  }

  const config = getConfig();
  const uiLang = resolveUiLanguage(config.language);
  const commitLangSetting = config.commitMessage.language;
  const lang =
    commitLangSetting === "ru" || commitLangSetting === "en"
      ? commitLangSetting
      : uiLang;

  const enabled = getEnabledModels().filter((m) => {
    const endpoint = resolveModelEndpoint(m.id);
    return Boolean(endpoint.baseUrl && endpointHasUsableKey(endpoint));
  });

  // Только модели, явно выбранные в Settings → Commit messages (порядок как в настройках).
  const configuredIds = config.commitMessage.modelIds
    .map((id) => String(id || "").trim())
    .filter(Boolean);
  if (!configuredIds.length) {
    throw new CommitMessageModelNotConfiguredError(
      uiLang === "ru"
        ? "Выберите модель для генерации сообщений коммита в настройках."
        : "Select a model for commit message generation in settings."
    );
  }
  const candidates = configuredIds.filter((id) =>
    enabled.some((m) => m.id === id)
  );
  if (!candidates.length) {
    throw new CommitMessageModelNotConfiguredError(
      uiLang === "ru"
        ? "Выбранные модели для сообщений коммита недоступны. Выберите другую в настройках."
        : "Selected commit message models are unavailable. Choose another in settings."
    );
  }

  const storedPrompt = String(
    vscode.workspace
      .getConfiguration("agentPanel")
      .get<string>("commitMessage.prompt") || ""
  ).trim();
  const hasCustomPrompt =
    Boolean(storedPrompt) && !isBuiltinCommitMessagePrompt(storedPrompt);
  const projectRule = await loadProjectCommitRule(cwd);
  const fallbackInstruction = hasCustomPrompt
    ? storedPrompt
    : defaultCommitMessagePromptForLanguage(lang);
  const instruction = projectRule || fallbackInstruction;
  // Если проектных правил нет, а fallback-промпт задан на русском — force lang="ru".
  const effectiveLang =
    !projectRule && hasCustomPrompt && /[а-яА-ЯёЁ]/.test(storedPrompt)
      ? "ru"
      : lang;
  const prompts = buildPrompts(
    effectiveLang,
    data.diff,
    data.source,
    instruction,
    rejection
  );

  // Reasoning-модели на большом diff регулярно не укладываются в 10 с;
  // корпоративный шлюз даёт всплески до 20+ с — с 30 с коммит уходил с шаблоном.
  const COMMIT_MODEL_TIMEOUT_MS = 60_000;
  // 256 съедался thinking-бюджетом reasoning-моделей → пустой content.
  // (Kimi/Claude/GLM registry всё равно поднимает floor до 16000.)
  const COMMIT_MAX_TOKENS = 1024;
  const tlsOptions = {
    rejectUnauthorized: config.rejectUnauthorized,
    caBundlePath: config.caBundlePath,
  };

  let lastError: unknown;
  // Одна выбранная модель — один повтор: разовый сбой шлюза не должен
  // превращать сообщение в шаблон «chore: обновить N файлов».
  const attempts = candidates.length === 1 ? [...candidates, ...candidates] : candidates;
  for (const modelId of attempts) {
    if (signal?.aborted) {
      throw new Error("aborted");
    }
    const endpoint = resolveModelEndpoint(modelId);
    if (!endpoint.baseUrl || !endpointHasUsableKey(endpoint)) {
      continue;
    }
    const client = getOpenAICompatibleClient(
      endpoint.baseUrl,
      endpoint.apiKey,
      tlsOptions
    );

    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), COMMIT_MODEL_TIMEOUT_MS);
    const signals: AbortSignal[] = [deadline.signal];
    if (signal) {
      signals.push(signal);
    }
    const combined = AbortSignal.any(signals);

    try {
      const requestBody: ChatCompletionRequest = {
        model: resolveApiModelId(modelId),
        messages: [
          { role: "system", content: prompts.system },
          { role: "user", content: prompts.user },
        ],
        temperature: 0.2,
        max_tokens: COMMIT_MAX_TOKENS,
      };
      const result = await client.chatCompletions(requestBody, combined);
      const cleaned = cleanCommitMessage(
        extractContentText(result.message.content)
      );
      if (cleaned) {
        return cleaned;
      }
      // Пустой content: reasoning-модель могла уйти в thinking. Один повтор
      // с отключённым thinking, затем — извлечение строки из reasoning_content.
      const reasoning =
        typeof result.message.reasoning_content === "string"
          ? result.message.reasoning_content
          : "";
      if (resolveModelSupportsReasoningEffort(modelId)) {
        try {
          const retried = await client.chatCompletions(
            { ...requestBody, reasoning_effort: "none" },
            combined
          );
          const retryCleaned = cleanCommitMessage(
            extractContentText(retried.message.content)
          );
          if (retryCleaned) {
            return retryCleaned;
          }
        } catch {
          // Гейтвей не принял reasoning_effort — остаётся извлечение.
        }
      }
      const fromReasoning = extractCommitMessageFromReasoning(reasoning);
      if (fromReasoning) {
        return fromReasoning;
      }
      lastError = new Error(
        lang === "ru" ? `${modelId}: пустой ответ` : `${modelId}: empty response`
      );
    } catch (error) {
      if (signal?.aborted) {
        throw new Error("aborted");
      }
      lastError = deadline.signal.aborted
        ? new Error(
            lang === "ru"
              ? `${modelId}: таймаут ${COMMIT_MODEL_TIMEOUT_MS / 1000} с`
              : `${modelId}: timed out after ${COMMIT_MODEL_TIMEOUT_MS / 1000}s`
          )
        : error;
    } finally {
      clearTimeout(timer);
    }
  }

  const reason =
    lastError instanceof Error
      ? lastError.message
      : String(
          lastError || (lang === "ru" ? "неизвестная ошибка" : "unknown error")
        );
  throw new Error(
    lang === "ru"
      ? `Все выбранные модели завершились ошибкой. Последняя: ${reason}`
      : `All selected models failed. Last error: ${reason}`
  );
}

export async function generateCommitMessage(
  arg?: unknown
): Promise<void> {
  const preferredUri = asUri(arg);
  const api = await getGitApi();
  if (!api) {
    void vscode.window.showWarningMessage(
      "Git extension is not available."
    );
    return;
  }

  const repo = resolveActiveRepository(api, preferredUri);
  if (!repo) {
    void vscode.window.showWarningMessage("No Git repository found.");
    return;
  }

  const cwd = repo.rootUri.fsPath;
  const collected = await collectCommitDiff(cwd);
  if (!collected) {
    void vscode.window.showWarningMessage("No changes to commit.");
    return;
  }

  const lang = resolveUiLanguage(getConfig().language);

  try {
    // Быстрый preflight без спиннера: нет модели → сразу предупреждение + «Выбрать».
    const configured = getConfig()
      .commitMessage.modelIds.map((id) => String(id || "").trim())
      .filter(Boolean);
    if (!configured.length) {
      throw new CommitMessageModelNotConfiguredError(
        lang === "ru"
          ? "Выберите модель для генерации сообщений коммита в настройках."
          : "Select a model for commit message generation in settings."
      );
    }

    const message = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title:
          lang === "ru"
            ? "Harbor Agents: генерирую сообщение коммита…"
            : "Harbor Agents: generating commit message…",
        cancellable: true,
      },
      async (_progress, token) => {
        const abort = new AbortController();
        token.onCancellationRequested(() => abort.abort());
        return composeCommitMessageText(cwd, collected, abort.signal);
      }
    );

    if (!message) {
      void vscode.window.showWarningMessage(
        lang === "ru"
          ? "Модель вернула пустое сообщение коммита."
          : "The model returned an empty commit message."
      );
      return;
    }

    repo.inputBox.value = message;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "AbortError" || /aborted/i.test(error.message))
    ) {
      return;
    }
    if (isCommitMessageModelNotConfiguredError(error)) {
      const selectLabel = lang === "ru" ? "Выбрать" : "Select";
      const picked = await vscode.window.showWarningMessage(
        error.message,
        selectLabel
      );
      if (picked === selectLabel) {
        await vscode.commands.executeCommand(
          "agentPanel.openCommitMessageSettings"
        );
      }
      return;
    }
    const text = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(
      lang === "ru"
        ? `Не удалось сгенерировать сообщение коммита: ${text}`
        : `Failed to generate commit message: ${text}`
    );
  }
}

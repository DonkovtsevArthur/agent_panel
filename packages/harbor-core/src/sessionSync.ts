/**
 * Синхронизация файла сессии между версиями Harbor (VS Code, JetBrains,
 * Harbor Desktop, веб-версия, CLI). Все версии пишут в один файл проекта
 * (`sharedSessionPath`), поэтому:
 *   - перед записью стор сливается с тем, что уже на диске (трёхсторонний
 *     merge относительно последнего известного состояния);
 *   - внешние изменения доставляются watcher'ом (`watchSessionFile`).
 *
 * UI-поля (activeAgentId / activeChatId / screen) остаются локальными:
 * у каждого окна своя навигация.
 */
import * as fs from "fs";
import * as path from "path";

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as AnyRecord)
    : undefined;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }
  const record = asRecord(value);
  if (record) {
    const out: AnyRecord = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) {
        out[key] = stableValue(entry);
      }
    }
    return out;
  }
  return value;
}

/** Каноническая JSON-строка (ключи отсортированы) для сравнения сторов. */
export function stableJson(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

/**
 * Каноническая JSON-строка только синхронизируемого содержимого стора
 * (`agents` + `chats`). UI-поля (activeAgentId / activeChatId / screen)
 * локальны для каждого окна и не считаются изменением.
 */
export function syncableSessionJson(raw: unknown): string {
  const rec = asRecord(raw);
  if (!rec) {
    return stableJson(raw ?? null);
  }
  return stableJson({
    agents: Array.isArray(rec.agents) ? rec.agents : [],
    chats: asRecord(rec.chats) ?? {},
  });
}

/** Читает файл сессии; при отсутствии/битом JSON возвращает undefined. */
export function readSessionStoreFile(filePath: string): unknown | undefined {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function timeOf(value: unknown): number {
  const rec = asRecord(value);
  if (!rec) return 0;
  for (const key of ["updatedAt", "createdAt", "archivedAt"]) {
    const n = rec[key];
    if (typeof n === "number" && Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/**
 * Выбирает значение по ключу при трёхстороннем слиянии.
 * `undefined` означает отсутствие записи (в т.ч. удаление).
 */
function pickEntry(
  baseV: unknown,
  localV: unknown,
  remoteV: unknown
): unknown {
  const baseHas = baseV !== undefined;
  const localHas = localV !== undefined;
  const remoteHas = remoteV !== undefined;
  const localChanged = localHas
    ? !baseHas || stableJson(localV) !== stableJson(baseV)
    : baseHas;
  const remoteChanged = remoteHas
    ? !baseHas || stableJson(remoteV) !== stableJson(baseV)
    : baseHas;

  if (!localHas) {
    if (!baseHas) return remoteHas ? remoteV : undefined; // создано только удалённо
    return undefined; // локальное удаление — побеждает
  }
  if (!remoteHas) {
    if (!baseHas) return localV; // создано локально
    if (!localChanged && remoteChanged) return undefined; // удалено удалённо
    return localV;
  }
  // обе стороны имеют запись
  if (!localChanged) return remoteV;
  if (!remoteChanged) return localV;
  // изменено с двух сторон (или создано обеими) — берём более свежую;
  // при равном времени — детерминированно по содержимому, иначе два хоста
  // выбирали бы каждый «свой» вариант и бесконечно переписывали файл.
  const localTime = timeOf(localV);
  const remoteTime = timeOf(remoteV);
  if (localTime !== remoteTime) {
    return remoteTime > localTime ? remoteV : localV;
  }
  return stableJson(remoteV) > stableJson(localV) ? remoteV : localV;
}

function idOf(value: unknown): string | undefined {
  const rec = asRecord(value);
  const id = rec?.id;
  return typeof id === "string" && id ? id : undefined;
}

/**
 * Трёхстороннее слияние сторов v2 (`{agents: [], chats: {}}`).
 * `base` — последнее известное состояние диска (может быть undefined/невалиден).
 */
export function mergeSessionStores(
  baseRaw: unknown,
  localRaw: unknown,
  remoteRaw: unknown
): unknown {
  const local = asRecord(localRaw);
  const remote = asRecord(remoteRaw);
  if (!local) return remoteRaw ?? localRaw;
  if (!remote) return localRaw;
  const base = asRecord(baseRaw) ?? {};

  const baseChats = asRecord(base.chats) ?? {};
  const localChats = asRecord(local.chats) ?? {};
  const remoteChats = asRecord(remote.chats) ?? {};
  const chats: AnyRecord = {};
  const chatIds = new Set([
    ...Object.keys(baseChats),
    ...Object.keys(localChats),
    ...Object.keys(remoteChats),
  ]);
  for (const id of chatIds) {
    const chosen = pickEntry(baseChats[id], localChats[id], remoteChats[id]);
    if (chosen !== undefined) chats[id] = chosen;
  }

  const baseAgents = Array.isArray(base.agents) ? base.agents : [];
  const localAgents = Array.isArray(local.agents) ? local.agents : [];
  const remoteAgents = Array.isArray(remote.agents) ? remote.agents : [];
  const baseById = new Map<string, unknown>();
  for (const agent of baseAgents) {
    const id = idOf(agent);
    if (id) baseById.set(id, agent);
  }
  const localById = new Map<string, unknown>();
  for (const agent of localAgents) {
    const id = idOf(agent);
    if (id) localById.set(id, agent);
  }
  const remoteById = new Map<string, unknown>();
  for (const agent of remoteAgents) {
    const id = idOf(agent);
    if (id) remoteById.set(id, agent);
  }
  // Порядок агентов не должен зависеть от того, какая сторона сливает:
  // иначе новый чат (unshift слева) у одного хоста остаётся первым, а у
  // второго приезжает в конец — и оба бесконечно переписывают общий файл.
  // Поэтому: новые (не из base) агенты — в начало, по убыванию createdAt;
  // остальные — в порядке base.
  const chosenById = new Map<string, unknown>();
  const chosenIds = new Set<string>([
    ...localById.keys(),
    ...remoteById.keys(),
    ...baseById.keys(),
  ]);
  for (const id of chosenIds) {
    const chosen = pickEntry(
      baseById.get(id),
      localById.get(id),
      remoteById.get(id)
    );
    if (chosen !== undefined) {
      chosenById.set(id, chosen);
    }
  }
  const createdOf = (value: unknown): number => {
    const rec = asRecord(value);
    const created = rec?.createdAt;
    if (typeof created === "number" && Number.isFinite(created)) {
      return created;
    }
    return timeOf(value);
  };
  const added: string[] = [];
  const baseOrder: string[] = [];
  const inBaseOrder = new Set<string>();
  for (const agent of baseAgents) {
    const id = idOf(agent);
    if (id && !inBaseOrder.has(id) && chosenById.has(id)) {
      inBaseOrder.add(id);
      baseOrder.push(id);
    }
  }
  for (const id of chosenById.keys()) {
    if (!baseById.has(id)) {
      added.push(id);
    }
  }
  added.sort((a, b) => {
    const diff = createdOf(chosenById.get(b)) - createdOf(chosenById.get(a));
    if (diff !== 0) return diff;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const agentOrder = [...added, ...baseOrder];
  const orderedIds = new Set(agentOrder);
  for (const id of chosenById.keys()) {
    if (!orderedIds.has(id)) {
      agentOrder.push(id);
    }
  }
  const agents = agentOrder
    .map((id) => chosenById.get(id))
    .filter((value) => value !== undefined);

  return { ...local, agents, chats };
}

export interface WatchSessionFileOptions {
  /** Задержка дебаунса событий файловой системы (мс). */
  debounceMs?: number;
  /** Частота страховочного опроса (мс); 0 — выключить. */
  pollMs?: number;
}

/**
 * Наблюдает за файлом сессии и вызывает `onStore` при его изменении извне
 * (включая атомарную замену через rename). Собственные записи хоста тоже
 * приходят сюда — хост отсеивает их сравнением с последним синхронизированным
 * состоянием (`stableJson`).
 */
export function watchSessionFile(
  filePath: string,
  onStore: (store: unknown) => void,
  options?: WatchSessionFileOptions
): () => void {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const debounceMs = options?.debounceMs ?? 80;
  const pollMs = options?.pollMs ?? 2000;
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* watcher всё равно попробует watch ниже */
  }
  let lastRaw: string | undefined;
  let lastStat = "";
  const statKey = (): string => {
    try {
      const st = fs.statSync(filePath);
      return `${st.size}:${st.mtimeMs}`;
    } catch {
      return "";
    }
  };
  try {
    lastRaw = fs.readFileSync(filePath, "utf8");
    lastStat = statKey();
  } catch {
    lastRaw = undefined;
  }
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const check = () => {
    if (closed) return;
    // Файл сессии бывает в десятки мегабайт: без stat-проверки опрос каждые
    // 2 с читал и декодировал его целиком даже без изменений.
    const stat = statKey();
    if (stat && stat === lastStat) return;
    let raw: string | undefined;
    try {
      raw = fs.readFileSync(filePath, "utf8");
    } catch {
      raw = undefined;
    }
    if (raw === undefined) {
      if (lastRaw !== undefined) {
        lastRaw = undefined;
        lastStat = stat;
      }
      return; // файл удалён — ждём следующей записи
    }
    if (raw === lastRaw) {
      lastStat = stat;
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return; // недописанный/битый JSON — следующее событие догонит
    }
    lastRaw = raw;
    lastStat = stat;
    onStore(parsed);
  };

  const schedule = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(check, debounceMs);
    timer.unref?.();
  };

  let watcher: fs.FSWatcher | undefined;
  try {
    watcher = fs.watch(dir, (_event, filename) => {
      if (!filename || filename.toString() === base) schedule();
    });
    watcher.on("error", () => undefined);
  } catch {
    watcher = undefined;
  }
  let poll: ReturnType<typeof setInterval> | undefined;
  if (pollMs > 0) {
    poll = setInterval(check, pollMs);
    poll.unref?.();
  }

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    try {
      watcher?.close();
    } catch {
      /* ignore */
    }
    if (poll) clearInterval(poll);
  };
}

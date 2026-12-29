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
 *
 * Слияние идёт на двух уровнях:
 *   - агенты, чаты и метаданные чата (title, updatedAt и т.п.) — `pickEntry`
 *     «более свежий updatedAt», как и раньше;
 *   - сообщения внутри чата (`uiMessages` / `history` / `messages`) — по
 *     ключу сообщения. Иначе два окна, дописавшие в один чат, теряли бы все
 *     сообщения одного из окон целиком (побеждал один вариант чата).
 */
import * as crypto from "crypto";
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
 * Кэш канонических строк на один вызов merge. Сериализация каждого значения
 * (сообщение, чат, агент — они участвуют в нескольких сравнениях) считается
 * ровно один раз за вызов. Кэш живёт только внутри вызова: данные между
 * вызовами могут меняться на месте.
 */
function makeCanon(): (value: unknown) => string {
  const cache = new WeakMap<object, string>();
  return (value: unknown): string => {
    if (typeof value === "object" && value !== null) {
      const cached = cache.get(value);
      if (cached !== undefined) {
        return cached;
      }
      const json = stableJson(value);
      cache.set(value, json);
      return json;
    }
    return stableJson(value);
  };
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
 * Время версии сообщения для конфликта «изменено с двух сторон»: `updatedAt`
 * записи, затем `ts` (в UiMessage поле времени именно `ts`).
 */
function timeOfMessage(value: unknown): number {
  const rec = asRecord(value);
  if (!rec) return 0;
  for (const key of ["updatedAt", "ts", "createdAt", "archivedAt"]) {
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
  remoteV: unknown,
  canon: (value: unknown) => string
): unknown {
  const baseHas = baseV !== undefined;
  const localHas = localV !== undefined;
  const remoteHas = remoteV !== undefined;
  const localChanged = localHas
    ? !baseHas || canon(localV) !== canon(baseV)
    : baseHas;
  const remoteChanged = remoteHas
    ? !baseHas || canon(remoteV) !== canon(baseV)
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
  return canon(remoteV) > canon(localV) ? remoteV : localV;
}

function idOf(value: unknown): string | undefined {
  const rec = asRecord(value);
  const id = rec?.id;
  return typeof id === "string" && id ? id : undefined;
}

/**
 * Списки сообщений внутри чата. Реальная форма стора (см. ChatSession в
 * src/sessionStore.ts / @harbor/host-protocol) хранит два параллельных
 * списка — `uiMessages` (лента) и `history` (контекст модели); `messages`
 * поддержан для старых/сторонних форм.
 */
const MESSAGE_LIST_FIELDS = ["uiMessages", "history", "messages"];

/** Текст сообщения: `text` (UiMessage) либо `content` (ChatMessage). */
function messageText(value: unknown): string {
  const rec = asRecord(value);
  if (!rec) return "";
  const text = rec.text;
  if (typeof text === "string") return text;
  const content = rec.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    let out = "";
    for (const part of content) {
      const recPart = asRecord(part);
      if (recPart && typeof recPart.text === "string") {
        out += recPart.text;
      }
    }
    return out;
  }
  return "";
}

function hashText(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

/**
 * Ключ сообщения при слиянии:
 *   - явный `id`, если форма его хранит;
 *   - `step.stepId` — у карточек инструментов он стабилен и не меняется при
 *     догрузке статуса/результата;
 *   - иначе устойчивый ключ `ts + role + hash(текст)` (у UiMessage id нет —
 *     см. `UiMessage` в @harbor/host-protocol; в хеш входят также
 *     `tool_call_id` / `name`, чтобы не склеивать разные tool-сообщения).
 */
function messageKey(value: unknown): string {
  const rec = asRecord(value);
  if (!rec) return `raw:${stableJson(value)}`;
  const id = rec.id;
  if (typeof id === "string" && id) return `id:${id}`;
  const step = asRecord(rec.step);
  const stepId = step?.stepId;
  if (typeof stepId === "string" && stepId) return `step:${stepId}`;
  const ts = rec.ts;
  const tsPart = typeof ts === "number" && Number.isFinite(ts) ? String(ts) : "";
  const role = typeof rec.role === "string" ? rec.role : "";
  const toolCallId = typeof rec.tool_call_id === "string" ? rec.tool_call_id : "";
  const name = typeof rec.name === "string" ? rec.name : "";
  const payload = `${messageText(value)}\u0000${toolCallId}\u0000${name}`;
  return `k:${tsPart}|${role}|${hashText(payload)}`;
}

/**
 * «Слот» сообщения — место в ленте, которое занимают версии одного и того же
 * сообщения. Нужен, чтобы узнать одно и то же сообщение, отредактированное с
 * двух сторон: правка меняет текст, а значит и ключ. Для сообщений со
 * стабильным id/stepId слот совпадает с ключом (правка уже опознаётся по
 * ключу).
 */
function messageSlot(value: unknown, key: string): string {
  if (key.startsWith("id:") || key.startsWith("step:") || key.startsWith("raw:")) {
    return key;
  }
  const rec = asRecord(value);
  if (!rec) return key;
  const ts = rec.ts;
  const tsPart = typeof ts === "number" && Number.isFinite(ts) ? String(ts) : "";
  const role = typeof rec.role === "string" ? rec.role : "";
  return `${role}\u0000${tsPart}`;
}

interface MessageEntry {
  key: string;
  value: unknown;
  canon: string;
  time: number;
  slot: string;
}

/**
 * Разбирает список сообщений на записи с ключами. Одинаковые сообщения в
 * пределах одного списка (например, две одинаковые строки инструментов с
 * одним ts) получают ключ с номером вхождения, чтобы ни одно не потерялось.
 */
function collectMessages(
  list: unknown,
  canon: (value: unknown) => string
): { byKey: Map<string, MessageEntry>; order: string[] } {
  const byKey = new Map<string, MessageEntry>();
  const order: string[] = [];
  if (!Array.isArray(list)) {
    return { byKey, order };
  }
  const used = new Map<string, number>();
  for (const item of list) {
    const baseKey = messageKey(item);
    const n = used.get(baseKey) ?? 0;
    used.set(baseKey, n + 1);
    const key = n === 0 ? baseKey : `${baseKey}#${n}`;
    if (byKey.has(key)) continue;
    byKey.set(key, {
      key,
      value: item,
      canon: canon(item),
      time: timeOfMessage(item),
      slot: messageSlot(item, baseKey),
    });
    order.push(key);
  }
  return { byKey, order };
}

/**
 * Более свежая версия одного сообщения (по ts/updatedAt записи); при равном
 * времени — детерминированно по содержимому, чтобы оба хоста выбирали один и
 * тот же вариант при любом порядке сторон.
 */
function fresherValue(a: unknown, b: unknown, canon: (value: unknown) => string): unknown {
  const timeA = timeOfMessage(a);
  const timeB = timeOfMessage(b);
  if (timeA !== timeB) return timeA > timeB ? a : b;
  return canon(b) > canon(a) ? b : a;
}

/** Более свежая из двух записей одного сообщения (правка с двух сторон). */
function fresherEntry(a: MessageEntry, b: MessageEntry): MessageEntry {
  if (a.time !== b.time) return a.time > b.time ? a : b;
  if (a.canon !== b.canon) return a.canon > b.canon ? a : b;
  return a.key > b.key ? a : b;
}

/**
 * Трёхсторонний выбор одной версии сообщения (`undefined` = удалено).
 * Симметричен относительно local/remote: создание с любой стороны
 * сохраняется, удаление побеждает только неизменённую версию, изменение
 * важнее удаления, «изменено с обеих сторон» решается по свежести.
 */
function resolveMessageEntry(
  baseV: unknown,
  localV: unknown,
  remoteV: unknown,
  canon: (value: unknown) => string
): unknown | undefined {
  const baseHas = baseV !== undefined;
  const localHas = localV !== undefined;
  const remoteHas = remoteV !== undefined;
  if (localHas && remoteHas) {
    if (canon(localV) === canon(remoteV)) return localV;
    return fresherValue(localV, remoteV, canon);
  }
  if (localHas) {
    if (!baseHas) return localV; // создано локально
    if (canon(localV) === canon(baseV)) return undefined; // не меняли — удаление удалённо побеждает
    return localV; // изменено локально важнее удаления удалённо
  }
  if (remoteHas) {
    if (!baseHas) return remoteV; // создано удалённо
    if (canon(remoteV) === canon(baseV)) return undefined;
    return remoteV;
  }
  return undefined;
}

/**
 * Детерминированный порядок объединённых сообщений. Сохраняет относительный
 * порядок каждой из сторон (иначе рассыпается связка tool_calls ↔ их
 * результаты) и хронологию по времени сообщения. Жадный выбор минимального
 * доступного узла по (время, ключ) делает результат одинаковым при любом
 * порядке сторон и стабильным при повторном слиянии.
 */
function orderMergedSequences(
  localOrder: string[],
  remoteOrder: string[],
  entries: Map<string, MessageEntry>
): string[] {
  const nodes = [...entries.keys()];
  if (nodes.length <= 1) return nodes;
  const cmp = (a: string, b: string): number => {
    const ea = entries.get(a);
    const eb = entries.get(b);
    const ta = ea ? ea.time : 0;
    const tb = eb ? eb.time : 0;
    if (ta !== tb) return ta - tb;
    return a < b ? -1 : a > b ? 1 : 0;
  };
  const indeg = new Map<string, number>();
  const nexts = new Map<string, Set<string>>();
  for (const key of nodes) {
    indeg.set(key, 0);
    nexts.set(key, new Set());
  }
  const addEdge = (from: string, to: string): void => {
    if (from === to) return;
    const set = nexts.get(from);
    if (!set || set.has(to)) return;
    set.add(to);
    indeg.set(to, (indeg.get(to) ?? 0) + 1);
  };
  for (const seq of [localOrder, remoteOrder]) {
    for (let i = 1; i < seq.length; i += 1) {
      addEdge(seq[i - 1], seq[i]);
    }
  }
  const sortedNodes = [...nodes].sort(cmp);
  const ready: string[] = nodes.filter((key) => (indeg.get(key) ?? 0) === 0).sort(cmp);
  const insertReady = (key: string): void => {
    let lo = 0;
    let hi = ready.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmp(ready[mid], key) <= 0) lo = mid + 1;
      else hi = mid;
    }
    ready.splice(lo, 0, key);
  };
  const out: string[] = [];
  const done = new Set<string>();
  while (done.size < nodes.length) {
    let pick = ready.shift();
    while (pick !== undefined && done.has(pick)) pick = ready.shift();
    if (pick === undefined) {
      // Порядки сторон противоречат друг другу (цикл) — детерминированно
      // ломаем его минимальным узлом, чтобы оба хоста сошлись к одному файлу.
      for (const key of sortedNodes) {
        if (!done.has(key)) {
          pick = key;
          break;
        }
      }
      if (pick === undefined) break;
    }
    done.add(pick);
    out.push(pick);
    const successors = nexts.get(pick);
    if (successors) {
      for (const nextKey of successors) {
        const left = (indeg.get(nextKey) ?? 0) - 1;
        indeg.set(nextKey, left);
        if (left <= 0 && !done.has(nextKey)) insertReady(nextKey);
      }
    }
  }
  return out;
}

/**
 * Слияние одного списка сообщений трёхсторонне:
 *   1. по каждому ключу — `resolveMessageEntry` (создания с обеих сторон не
 *      теряются; удаление побеждает только неизменённое сообщение);
 *   2. одно и то же сообщение, отредактированное с двух сторон (текст, а
 *      значит и ключ, поменялся у обеих): обе версии попадают в один слот
 *      `role|ts`, которого не было у других сообщений, — остаётся более
 *      свежая версия (по ts/updatedAt), при равенстве — детерминированно по
 *      содержимому;
 *   3. порядок — `orderMergedSequences` (хронология по ts, без ts — порядок
 *      каждой из сторон, ничья — по ключу).
 */
function mergeMessageLists(
  baseList: unknown,
  localList: unknown,
  remoteList: unknown,
  canon: (value: unknown) => string
): unknown[] {
  const base = collectMessages(baseList, canon);
  const local = collectMessages(localList, canon);
  const remote = collectMessages(remoteList, canon);

  const survivors = new Map<string, MessageEntry>();
  const allKeys = new Set<string>([...local.byKey.keys(), ...remote.byKey.keys()]);
  for (const key of allKeys) {
    const localEntry = local.byKey.get(key);
    const remoteEntry = remote.byKey.get(key);
    const baseEntry = base.byKey.get(key);
    const chosen = resolveMessageEntry(
      baseEntry?.value,
      localEntry?.value,
      remoteEntry?.value,
      canon
    );
    if (chosen === undefined) continue;
    const source = localEntry ?? remoteEntry;
    if (!source) continue;
    survivors.set(key, {
      key,
      value: chosen,
      canon: canon(chosen),
      time: timeOfMessage(chosen),
      slot: source.slot,
    });
  }

  // Правка одного и того же сообщения с двух сторон: после шага 1 это две
  // «созданные» записи в одном слоте. Сливаем их в более свежую версию.
  // Слот должен был быть занят и в base — иначе это просто два разных новых
  // сообщения с одинаковыми role|ts, и их нельзя склеивать.
  const baseSlots = new Set<string>();
  for (const entry of base.byKey.values()) baseSlots.add(entry.slot);
  const loneBySlot = new Map<string, { local?: MessageEntry; remote?: MessageEntry; ambiguous?: boolean }>();
  for (const [key, entry] of survivors) {
    if (base.byKey.has(key)) continue;
    const inLocal = local.byKey.has(key);
    const inRemote = remote.byKey.has(key);
    if (inLocal === inRemote) continue; // создано на обеих сторонах — это уже одно сообщение
    if (!baseSlots.has(entry.slot)) continue;
    const group = loneBySlot.get(entry.slot) ?? {};
    const side = inLocal ? "local" : "remote";
    if (group[side] || group.ambiguous) {
      group.ambiguous = true;
      loneBySlot.set(entry.slot, group);
      continue;
    }
    group[side] = entry;
    loneBySlot.set(entry.slot, group);
  }
  const remap = new Map<string, string>();
  for (const group of loneBySlot.values()) {
    if (group.ambiguous || !group.local || !group.remote) continue;
    const winner = fresherEntry(group.local, group.remote);
    const loser = winner === group.local ? group.remote : group.local;
    survivors.delete(loser.key);
    remap.set(loser.key, winner.key);
  }

  const mapSide = (side: { byKey: Map<string, MessageEntry>; order: string[] }): string[] => {
    const out: string[] = [];
    for (const key of side.order) {
      const mapped = remap.get(key) ?? (survivors.has(key) ? key : undefined);
      if (mapped === undefined) continue;
      if (out[out.length - 1] !== mapped) out.push(mapped);
    }
    return out;
  };
  const ordered = orderMergedSequences(mapSide(local), mapSide(remote), survivors);
  const result: unknown[] = [];
  for (const key of ordered) {
    const entry = survivors.get(key);
    if (entry) result.push(entry.value);
  }
  return result;
}

/**
 * Сливает сообщения выбранного варианта чата с сообщениями всех трёх
 * состояний (base/local/remote). Метаданные чата остаются теми, что выбрал
 * `pickEntry`.
 */
function mergeChatRecord(
  chosen: unknown,
  baseV: unknown,
  localV: unknown,
  remoteV: unknown,
  canon: (value: unknown) => string
): unknown {
  const winner = asRecord(chosen);
  if (!winner) return chosen;
  const base = asRecord(baseV);
  const local = asRecord(localV);
  const remote = asRecord(remoteV);
  const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  let out: AnyRecord | undefined;
  for (const field of MESSAGE_LIST_FIELDS) {
    const baseList = base?.[field];
    const localList = local?.[field];
    const remoteList = remote?.[field];
    const anyList =
      Array.isArray(baseList) || Array.isArray(localList) || Array.isArray(remoteList);
    if (!anyList) continue;
    const merged = mergeMessageLists(
      asArray(baseList),
      asArray(localList),
      asArray(remoteList),
      canon
    );
    if (!merged.length && !Array.isArray(winner[field])) continue;
    if (!out) out = { ...winner };
    out[field] = merged;
  }
  return out ?? chosen;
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
  const canon = makeCanon();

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
    const chosen = pickEntry(
      baseChats[id],
      localChats[id],
      remoteChats[id],
      canon
    );
    if (chosen === undefined) continue;
    chats[id] = mergeChatRecord(
      chosen,
      baseChats[id],
      localChats[id],
      remoteChats[id],
      canon
    );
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
      remoteById.get(id),
      canon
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
 *
 * Файл сессии бывает в десятки мегабайт: все чтения — асинхронные
 * (`fs.promises`), чтобы не блокировать event loop. Перекрывающиеся проверки
 * сериализуются флагом in-flight; событие во время чтения повторяет проверку
 * после его завершения.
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
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let rerun = false;

  const statKey = async (): Promise<string> => {
    try {
      const st = await fs.promises.stat(filePath);
      return `${st.size}:${st.mtimeMs}`;
    } catch {
      return "";
    }
  };
  const statKeySync = (): string => {
    try {
      const st = fs.statSync(filePath);
      return `${st.size}:${st.mtimeMs}`;
    } catch {
      return "";
    }
  };
  const readFileRaw = async (): Promise<string | undefined> => {
    try {
      return await fs.promises.readFile(filePath, "utf8");
    } catch {
      return undefined;
    }
  };

  const check = async (): Promise<void> => {
    if (closed) return;
    if (inFlight) {
      // событие во время чтения — повторим проверку после него
      rerun = true;
      return;
    }
    inFlight = true;
    try {
      // Файл сессии бывает в десятки мегабайт: без stat-проверки опрос каждые
      // 2 с читал и декодировал его целиком даже без изменений.
      const stat = await statKey();
      if (stat && stat === lastStat) return;
      const raw = await readFileRaw();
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
    } finally {
      inFlight = false;
      if (rerun && !closed) {
        rerun = false;
        void check();
      }
    }
  };

  // Стартовый захват состояния: stat снимается синхронно в момент создания
  // (это дешёвая метада), содержимое читается асинхронно. Если файл успел
  // измениться за время чтения — это и есть пропущенное событие: следующая
  // проверка доставит его как изменение.
  const creationStat = statKeySync();
  inFlight = true;
  void (async () => {
    try {
      const raw = await readFileRaw();
      const statAfter = await statKey();
      if (closed) return;
      if (statAfter === creationStat) {
        lastRaw = raw;
        lastStat = creationStat;
      } else {
        lastRaw = undefined;
        lastStat = "";
      }
    } finally {
      inFlight = false;
      if (rerun && !closed) {
        rerun = false;
        void check();
      }
    }
  })();

  const schedule = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void check();
    }, debounceMs);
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
    poll = setInterval(() => {
      void check();
    }, pollMs);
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

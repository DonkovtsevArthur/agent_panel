// Просмотр изменений файла в Harbor Desktop: построчный diff и его отрисовка
// (side-by-side / unified). Без внешних зависимостей — модуль импортирует
// desktop.ts и попадает в общий бандл dist/desktop.js.

export type DiffOp =
  | { kind: "equal"; oldLine: number; newLine: number; text: string }
  | { kind: "del"; oldLine: number; text: string }
  | { kind: "add"; newLine: number; text: string };

export type SideBySideRow = {
  old: { line: number; text: string; kind: "equal" | "del" } | null;
  new: { line: number; text: string; kind: "equal" | "add" } | null;
};

export type FileDiffPayload = {
  old: string;
  new: string;
  oldExists: boolean;
  newExists: boolean;
  binary: boolean;
};

const MAX_LCS_CELLS = 4_000_000;

function splitLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  // Завершающий перевод строки не образует отдельную пустую строку.
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Построчный diff: общий префикс/суффикс + LCS в середине. */
export function computeLineDiff(oldText: string, newText: string): DiffOp[] {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] ===
      newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);
  const ops: DiffOp[] = [];
  let oldNo = 1;
  let newNo = 1;

  for (let i = 0; i < prefix; i++) {
    ops.push({ kind: "equal", oldLine: oldNo++, newLine: newNo++, text: oldLines[i] });
  }

  const m = oldMid.length;
  const n = newMid.length;
  if (m > 0 && n > 0 && (m + 1) * (n + 1) <= MAX_LCS_CELLS) {
    const width = n + 1;
    const lcs = new Uint32Array((m + 1) * width);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (oldMid[i] === newMid[j]) {
          lcs[i * width + j] = lcs[(i + 1) * width + j + 1] + 1;
        } else {
          const down = lcs[(i + 1) * width + j];
          const right = lcs[i * width + j + 1];
          lcs[i * width + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldMid[i] === newMid[j]) {
        ops.push({ kind: "equal", oldLine: oldNo++, newLine: newNo++, text: oldMid[i] });
        i++;
        j++;
      } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
        ops.push({ kind: "del", oldLine: oldNo++, text: oldMid[i] });
        i++;
      } else {
        ops.push({ kind: "add", newLine: newNo++, text: newMid[j] });
        j++;
      }
    }
    while (i < m) {
      ops.push({ kind: "del", oldLine: oldNo++, text: oldMid[i++] });
    }
    while (j < n) {
      ops.push({ kind: "add", newLine: newNo++, text: newMid[j++] });
    }
  } else {
    // Слишком большая середина — показываем как полную замену блока.
    for (const line of oldMid) {
      ops.push({ kind: "del", oldLine: oldNo++, text: line });
    }
    for (const line of newMid) {
      ops.push({ kind: "add", newLine: newNo++, text: line });
    }
  }

  for (let i = oldLines.length - suffix; i < oldLines.length; i++) {
    ops.push({ kind: "equal", oldLine: oldNo++, newLine: newNo++, text: oldLines[i] });
  }
  return ops;
}

/** Пары строк для side-by-side: удаления и добавления одного блока — рядом. */
export function toSideBySide(ops: DiffOp[]): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  let index = 0;
  while (index < ops.length) {
    const op = ops[index];
    if (op.kind === "equal") {
      rows.push({
        old: { line: op.oldLine, text: op.text, kind: "equal" },
        new: { line: op.newLine, text: op.text, kind: "equal" },
      });
      index++;
      continue;
    }
    const dels: { line: number; text: string }[] = [];
    const adds: { line: number; text: string }[] = [];
    while (index < ops.length && ops[index].kind !== "equal") {
      const next = ops[index];
      if (next.kind === "del") {
        dels.push({ line: next.oldLine, text: next.text });
      } else if (next.kind === "add") {
        adds.push({ line: next.newLine, text: next.text });
      }
      index++;
    }
    const count = Math.max(dels.length, adds.length);
    for (let i = 0; i < count; i++) {
      const oldItem = dels[i];
      const newItem = adds[i];
      rows.push({
        old: oldItem ? { ...oldItem, kind: "del" } : null,
        new: newItem ? { ...newItem, kind: "add" } : null,
      });
    }
  }
  return rows;
}

export function diffTotals(ops: DiffOp[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.kind === "add") added++;
    else if (op.kind === "del") removed++;
  }
  return { added, removed };
}

function cell(className: string, text = ""): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export type DiffViewMode = "split" | "unified";

/** Отрисовать diff в контейнере (контейнер очищается). */
export function renderFileDiff(
  container: HTMLElement,
  path: string,
  diff: FileDiffPayload,
  mode: DiffViewMode
): void {
  container.replaceChildren();
  if (diff.binary) {
    const note = document.createElement("div");
    note.className = "desktop-diff-note";
    note.textContent = "Двоичный файл — текстовый просмотр изменений недоступен.";
    container.append(note);
    return;
  }
  const ops = computeLineDiff(diff.old, diff.new);
  const totals = diffTotals(ops);

  const head = document.createElement("div");
  head.className = "desktop-diff-file";
  const headPath = document.createElement("span");
  headPath.textContent = path;
  const headStats = document.createElement("span");
  headStats.className = "desktop-diff-file-stats";
  headStats.innerHTML = `<span class="add">+${totals.added}</span> <span class="del">−${totals.removed}</span>`;
  head.append(headPath, headStats);
  container.append(head);

  if (!ops.length) {
    const note = document.createElement("div");
    note.className = "desktop-diff-note";
    note.textContent = "Файл новый или пустой — изменений нет.";
    container.append(note);
    return;
  }
  if (totals.added === 0 && totals.removed === 0) {
    const note = document.createElement("div");
    note.className = "desktop-diff-note";
    note.textContent =
      "Файл не отличается от HEAD — изменений нет (возможно, они уже закоммичены или отменены).";
    container.append(note);
    return;
  }

  const grid = document.createElement("div");
  grid.className = mode === "unified" ? "desktop-diff-grid is-unified" : "desktop-diff-grid";

  if (mode === "unified") {
    const head = cell(
      "desktop-diff-head",
      "Содержимое — удалённые строки слева, добавленные справа"
    );
    head.style.gridColumn = "1 / -1";
    grid.append(head);
    for (const op of ops) {
      if (op.kind === "equal") {
        grid.append(
          cell("desktop-diff-num", String(op.oldLine)),
          cell("desktop-diff-num", String(op.newLine)),
          cell("desktop-diff-line", op.text)
        );
      } else if (op.kind === "del") {
        grid.append(
          cell("desktop-diff-num is-del", String(op.oldLine)),
          cell("desktop-diff-num is-del", ""),
          cell("desktop-diff-line is-del", "- " + op.text)
        );
      } else {
        grid.append(
          cell("desktop-diff-num is-add", ""),
          cell("desktop-diff-num is-add", String(op.newLine)),
          cell("desktop-diff-line is-add", "+ " + op.text)
        );
      }
    }
  } else {
    const oldHead = cell("desktop-diff-head", "Было (HEAD)");
    oldHead.style.gridColumn = "1 / 3";
    const newHead = cell("desktop-diff-head", "Стало (рабочая копия)");
    newHead.style.gridColumn = "3 / 5";
    grid.append(oldHead, newHead);
    for (const row of toSideBySide(ops)) {
      if (row.old) {
        const cls = row.old.kind === "del" ? " is-del" : "";
        grid.append(
          cell("desktop-diff-num" + cls, String(row.old.line)),
          cell("desktop-diff-line" + cls, row.old.text)
        );
      } else {
        grid.append(cell("desktop-diff-num desktop-diff-blank"), cell("desktop-diff-line desktop-diff-blank"));
      }
      if (row.new) {
        const cls = row.new.kind === "add" ? " is-add" : "";
        grid.append(
          cell("desktop-diff-num" + cls, String(row.new.line)),
          cell("desktop-diff-line" + cls, row.new.text)
        );
      } else {
        grid.append(cell("desktop-diff-num desktop-diff-blank"), cell("desktop-diff-line desktop-diff-blank"));
      }
    }
  }
  container.append(grid);
}

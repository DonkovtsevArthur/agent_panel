/**
 * Harbor extraTool: `update_spec_progress` — the agent reports progress on an
 * SDD spec from `docs/sdd/<slug>/tasks.md`. The host parses phases/tasks from
 * tasks.md and keeps per-spec statuses for the live session; the panel shows
 * the snapshot in the ring widget above the composer.
 */
import * as path from "path";
import type { AgentStepEvent } from "./agentSteps";
import {
  resolveSddSpec,
  type SpecPhaseProgress,
  type SpecProgressSnapshot,
  type SpecTaskStatus,
} from "./sddSpec";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const SPEC_PROGRESS_TOOL = "update_spec_progress";
/** Stable stepId — one spec widget per turn, upserted in place. */
export const SPEC_PROGRESS_STEP_ID = "spec-progress";

export interface SpecProgressToolContext {
  /** Turn workspace root (worktree-aware) — where `docs/sdd` lives. */
  cwd: string;
  emit: (event: AgentStepEvent) => void;
}

/** Per workspace+spec task statuses, kept for the host process lifetime. */
const statusesBySpec = new Map<string, Map<string, SpecTaskStatus>>();

/** Test hook: forget every accumulated spec status. */
export function resetSpecProgressState(): void {
  statusesBySpec.clear();
}

function normalizeStatus(raw: unknown): SpecTaskStatus {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  if (value === "done") {
    return "done";
  }
  if (value === "in_progress" || value === "in-progress" || value === "current") {
    return "in_progress";
  }
  return "pending";
}

export function createSpecProgressTool(
  createTool: CreateTool,
  context: SpecProgressToolContext
): unknown {
  const root = path.resolve(context.cwd || process.cwd());
  return createTool({
    name: SPEC_PROGRESS_TOOL,
    description: [
      "Report progress on an SDD spec (docs/sdd/<slug>/spec.md + tasks.md) shown to the user as a ring widget above the composer.",
      "Call it when starting work on a spec and after each finished task: pass `spec` (folder slug like `worktree-sessions`, the SDD-ID from tasks.md like `SDD-WT-001`, or a path to tasks.md) and `tasks` with status updates for the task IDs from tasks.md (exactly as written there, e.g. `T-2.4`).",
      "Status updates are merged: pass only the tasks that changed (`done` for the finished one, `in_progress` for the next). Final call: every task `done`.",
      "Skip the tool when the task is unrelated to a spec under docs/sdd.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        spec: {
          type: "string",
          description:
            "Spec reference: folder slug under docs/sdd (worktree-sessions), SDD-ID from tasks.md (SDD-WT-001), or path to tasks.md.",
        },
        tasks: {
          type: "array",
          description:
            "Status updates by task ID from tasks.md; merged with the previous statuses (unlisted tasks keep theirs).",
          items: {
            type: "object",
            properties: {
              id: {
                type: "string",
                description: "Task ID exactly as in tasks.md, e.g. T-2.4.",
              },
              status: {
                type: "string",
                enum: ["pending", "in_progress", "done"],
                description:
                  "Exactly one task should be 'in_progress' while working on it.",
              },
            },
            required: ["id", "status"],
          },
        },
      },
      required: ["spec", "tasks"],
    },
    execute: async (input: unknown) => {
      const raw = (input || {}) as { spec?: unknown; tasks?: unknown };
      const ref = String(raw.spec ?? "").trim();
      if (!ref) {
        return "update_spec_progress: pass spec (folder slug under docs/sdd, SDD-ID, or path to tasks.md).";
      }
      const resolved = resolveSddSpec(root, ref);
      if (!resolved) {
        return `update_spec_progress: spec «${ref}» not found under docs/sdd.`;
      }
      if (!resolved.total) {
        return `update_spec_progress: no tasks parsed from ${resolved.tasksRelPath}.`;
      }
      const stateKey = `${root}::${resolved.slug.toLowerCase()}`;
      let statuses = statusesBySpec.get(stateKey);
      if (!statuses) {
        statuses = new Map<string, SpecTaskStatus>();
        statusesBySpec.set(stateKey, statuses);
      }
      const canonicalById = new Map<string, string>();
      for (const phase of resolved.phases) {
        for (const task of phase.tasks) {
          canonicalById.set(task.id.toLowerCase(), task.id);
          if (!statuses.has(task.id)) {
            statuses.set(task.id, "pending");
          }
        }
      }
      // Drop stale entries if tasks.md changed since the last report.
      for (const id of [...statuses.keys()]) {
        if (!canonicalById.has(id.toLowerCase())) {
          statuses.delete(id);
        }
      }
      const unknownIds: string[] = [];
      const updates = Array.isArray(raw.tasks) ? raw.tasks : [];
      for (const item of updates.slice(0, 200)) {
        if (!item || typeof item !== "object") {
          continue;
        }
        const id = String((item as { id?: unknown }).id ?? "").trim();
        if (!id) {
          continue;
        }
        const canonical = canonicalById.get(id.toLowerCase());
        if (!canonical) {
          unknownIds.push(id);
          continue;
        }
        statuses.set(canonical, normalizeStatus((item as { status?: unknown }).status));
      }
      let done = 0;
      let total = 0;
      const phases: SpecPhaseProgress[] = resolved.phases.map((phase) => ({
        name: phase.name,
        tasks: phase.tasks.map((task) => {
          const status = statuses!.get(task.id) || "pending";
          total += 1;
          if (status === "done") {
            done += 1;
          }
          return {
            id: task.id,
            title: task.title,
            status,
            ...(typeof task.line === "number" ? { line: task.line } : {}),
          };
        }),
      }));
      const snapshot: SpecProgressSnapshot = {
        ...(resolved.specId ? { specId: resolved.specId } : {}),
        slug: resolved.slug,
        ...(resolved.title ? { title: resolved.title } : {}),
        tasksPath: resolved.tasksRelPath,
        phases,
        done,
        total,
        updatedAt: Date.now(),
      };
      const allDone = total > 0 && done === total;
      context.emit({
        stepId: SPEC_PROGRESS_STEP_ID,
        kind: "spec",
        name: SPEC_PROGRESS_TOOL,
        status: allDone ? "done" : "running",
        argsPreview: `${done}/${total}`,
        specProgress: snapshot,
      });
      const flat = phases.flatMap((phase) => phase.tasks);
      const current =
        flat.find((task) => task.status === "in_progress") ||
        flat.find((task) => task.status !== "done");
      const nextText = allDone
        ? "All tasks done."
        : current
          ? `Current: ${current.id} — ${current.title}.`
          : "Mark the next task in_progress.";
      const warn = unknownIds.length
        ? ` Unknown task ids ignored: ${unknownIds.join(", ")}.`
        : "";
      return `Spec ${resolved.specId || resolved.slug}: ${done}/${total} done. ${nextText}${warn}`;
    },
    timeoutMs: 5_000,
  });
}

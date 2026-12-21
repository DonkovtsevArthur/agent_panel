/**
 * Harbor extraTool: `update_todo` — the model maintains a visible task plan
 * card (the upstream focus_chain tool lives only in their VS Code app, so
 * Harbor ships this tool instead).
 */
import type { AgentStepEvent, TodoStepItem } from "./agentSteps";
import { emitTodoStep } from "./todoStepContext";
import { subagentCoordinator } from "./subagentCoordinator";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const TODO_TOOL = "update_todo";
/** Stable stepId — the webview card is upserted in place, one card per turn. */
export const TODO_STEP_ID = "todo-plan";

/** Card stepId for an owner: main keeps `todo-plan`, children get their own. */
export function todoStepIdForOwner(owner?: string): string {
  const who = String(owner || "main").trim() || "main";
  return who === "main" ? TODO_STEP_ID : `${TODO_STEP_ID}:${who}`;
}

/** Per-agent plan board context (root `main` or a child `agentId`). */
export interface TodoToolBoardContext {
  chatId: string;
  owner: string;
  emit: (event: AgentStepEvent) => void;
  /** Child card identity (omitted for the main agent). */
  agentId?: string;
  agentName?: string;
  agentRole?: string;
  agentDepth?: number;
}

function normalizeSteps(raw: unknown, defaultOwner?: string): TodoStepItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const steps: TodoStepItem[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const title = String((item as { title?: unknown }).title || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    if (!title) {
      continue;
    }
    const status = String((item as { status?: unknown }).status || "pending");
    const owner = String((item as { owner?: unknown }).owner || "").trim();
    steps.push({
      title,
      status:
        status === "in_progress" || status === "done" ? status : "pending",
      ...(owner || defaultOwner
        ? { owner: (owner || defaultOwner || "").slice(0, 40) }
        : {}),
    });
  }
  return steps;
}

export function createTodoTool(
  createTool: CreateTool,
  boardContext?: TodoToolBoardContext
): unknown {
  return createTool({
    name: TODO_TOOL,
    description: [
      "Maintain the visible task plan shown to the user as a progress card.",
      "Any task with actions, even a single step: call FIRST with the full step list (all 'pending', first 'in_progress'), then after each step with the FULL updated list (it replaces the card).",
      "Skip only for pure questions with no actions and small talk. Finale: every step 'done'.",
      "Main and sub-agents share one board: each step may carry `owner` ('main' for the root agent or a child agentId). A sub-agent may update only steps with its own owner; never touch another agent's steps.",
      "After calling this tool, IMMEDIATELY proceed to execute the next step — do NOT ask the user for confirmation.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          description: "Full task plan, 1-12 steps, in execution order.",
          items: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description: "Short imperative step title (max ~80 chars).",
              },
              status: {
                type: "string",
                enum: ["pending", "in_progress", "done"],
                description:
                  "Exactly one step should be 'in_progress' while working.",
              },
              owner: {
                type: "string",
                description:
                  "Optional step owner ('main' or a child agentId). Omit for the caller's own steps.",
              },
            },
            required: ["title", "status"],
          },
        },
      },
      required: ["steps"],
    },
    execute: async (input: unknown) => {
      const raw = (input as { steps?: unknown } | null)?.steps;
      const steps = normalizeSteps(raw, boardContext?.owner);
      if (!steps.length) {
        return "No valid steps provided. Pass steps: [{title, status}].";
      }
      let displaySteps = steps;
      if (boardContext) {
        const result = subagentCoordinator.updateBoard(
          boardContext.chatId,
          boardContext.owner,
          steps
        );
        if (!result.ok) {
          return result.error || "update_todo: step belongs to another agent.";
        }
        displaySteps = result.steps;
      }
      const done = displaySteps.filter((s) => s.status === "done").length;
      const childOwner =
        boardContext && String(boardContext.owner || "main").trim() !== "main"
          ? boardContext
          : undefined;
      const event: AgentStepEvent = {
        stepId: boardContext
          ? todoStepIdForOwner(boardContext.owner)
          : TODO_STEP_ID,
        kind: "todo",
        name: TODO_TOOL,
        status: done === displaySteps.length ? "done" : "running",
        steps: displaySteps,
        argsPreview: `${done}/${displaySteps.length}`,
        ...(childOwner
          ? {
              agentId: String(childOwner.agentId || childOwner.owner),
              ...(childOwner.agentName
                ? { agentName: childOwner.agentName }
                : {}),
              ...(childOwner.agentRole
                ? { agentRole: childOwner.agentRole }
                : {}),
              ...(typeof childOwner.agentDepth === "number"
                ? { agentDepth: childOwner.agentDepth }
                : {}),
            }
          : {}),
      };
      if (boardContext) {
        boardContext.emit(event);
      } else {
        emitTodoStep(event);
      }
      return `Plan updated (${done}/${displaySteps.length} done). Continue with the next step.`;
    },
    timeoutMs: 5_000,
  });
}

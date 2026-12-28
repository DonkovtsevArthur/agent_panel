/**
 * Harbor extra tools for the Pi runtime. Every Harbor tool factory
 * (todoTool / verifyEditsTool / httpTool / projectMemory / codeNav /
 * inspectImagesTool) is built on the shared `createTool` contract, so a thin
 * adapter makes them reusable on Pi unchanged — Pi custom tools use
 * `parameters` + `execute(toolCallId, params, signal) -> AgentToolResult`
 * (`{ content: [{ type: "text", text }], details }`; see `createPiActivateTool`
 * in runtime/piTurnRunner.ts).
 */
import { createTodoTool, type TodoToolBoardContext } from "./todoTool";
import {
  createSpecProgressTool,
  type SpecProgressToolContext,
} from "./specProgressTool";
import { createVerifyEditsTool, noteTurnEditedPath } from "./verifyEditsTool";
import { createHttpTool } from "./httpTool";
import { createRememberTool } from "./projectMemory";
import {
  createCodeNavTool,
  createRenameSymbolTool,
  getCodeNavHostBackend,
} from "./codeNav";
import { createVscodeCodeNavBackend } from "./codeNavVscode";
import { createInspectImagesTool } from "./inspectImagesTool";
import { createSuggestNextStepsTool } from "./suggestNextStepsTool";
import { createGenerateImagesTool, type GenerateImagesConfig } from "./generateImagesTool";
import { createRenderArtifactTool } from "./renderArtifactTool";
import { createScheduleTaskTool } from "./scheduler/agentTool";

/** Shared `createTool` contract used by every Harbor tool factory. */
export type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

/** Pi custom-tool shape (see `createPiActivateTool` in runtime/piTurnRunner.ts). */
export type PiCustomTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (
    toolCallId: string,
    params: unknown,
    signal?: AbortSignal
  ) => Promise<{
    content: Array<{ type: "text"; text: string }>;
    details: unknown;
  }>;
  /** Metadata only — Pi does not enforce tool timeouts. */
  timeoutMs?: number;
};

function toOutput(result: unknown): string {
  if (result === null || result === undefined) {
    return "";
  }
  if (typeof result === "string") {
    return result;
  }
  const json = JSON.stringify(result);
  return typeof json === "string" ? json : String(result);
}

/**
 * Adapter: `createTool` config → Pi custom tool. The factories' `execute`
 * gets `(params, { signal })`; its result becomes the model-facing `content`
 * text (stringified) while `details` keeps the raw value for UI / logs.
 */
export function createPiTool(config: Parameters<CreateTool>[0]): unknown {
  const tool: PiCustomTool = {
    name: config.name,
    description: config.description,
    parameters: config.inputSchema,
    execute: async (
      _toolCallId: string,
      params: unknown,
      signal?: AbortSignal
    ) => {
      const result = await config.execute(params, { signal });
      return {
        content: [{ type: "text" as const, text: toOutput(result) }],
        details: result,
      };
    },
  };
  if (config.timeoutMs !== undefined) {
    tool.timeoutMs = config.timeoutMs;
  }
  return tool;
}

export type HarborPiExtraToolsInput = {
  cwd: string;
  memoryRoot: () => string;
  allowedHosts?: string[];
  allowRenameSymbol: boolean;
  enableTodo: boolean;
  enableArtifacts: boolean;
  /** `generate_images` config — the tool registers only with an endpoint. */
  images?: GenerateImagesConfig;
  enableSuggestSteps: boolean;
  /** Project memory (`remember`): root agent only; default on for callers. */
  enableRemember?: boolean;
  /** Shared owner-scoped task board context for update_todo. */
  todoBoard?: TodoToolBoardContext;
  /** SDD spec progress widget: only the root agent in Agent/Plan. */
  enableSpecProgress?: boolean;
  specProgress?: SpecProgressToolContext;
  plannerModelId: string;
  /** Present only on hosts with the task scheduler (Desktop Tauri / Web). */
  scheduleTask?: {
    schedulerPath: string;
    projectPath: string;
    defaultModel?: string;
    defaultAgentMode?: string;
  };
};

/**
 * The Harbor extra tools for one Pi turn, in tool-list order. Factories that
 * decline to register (e.g. `inspect_images` on a vision-capable model) are
 * filtered out.
 */
export function harborPiExtraTools(input: HarborPiExtraToolsInput): unknown[] {
  // Same shape as the legacy host's `harborCodeNavTools`.
  const options = {
    workspaceRoot: input.cwd || input.memoryRoot() || process.cwd(),
    getBackend: () => getCodeNavHostBackend() || createVscodeCodeNavBackend(),
    onFilesChanged: (paths: string[]) => {
      for (const p of paths) {
        noteTurnEditedPath(p);
      }
    },
  };
  const tools: unknown[] = [
    ...(input.enableTodo
      ? [createTodoTool(createPiTool, input.todoBoard)]
      : []),
    ...(input.enableSpecProgress && input.specProgress
      ? [createSpecProgressTool(createPiTool, input.specProgress)]
      : []),
    createVerifyEditsTool(createPiTool),
    ...(input.enableSuggestSteps
      ? [createSuggestNextStepsTool(createPiTool)]
      : []),
    createHttpTool(createPiTool, { allowedHosts: input.allowedHosts }),
    ...(input.enableRemember !== false
      ? [createRememberTool(createPiTool, input.memoryRoot)]
      : []),
    createCodeNavTool(createPiTool, options),
    ...(input.enableArtifacts
      ? [createRenderArtifactTool(createPiTool, input.cwd)]
      : []),
    ...(input.images && input.images.endpoint
      ? [createGenerateImagesTool(createPiTool, input.images, input.cwd)]
      : []),
    ...(input.scheduleTask
      ? [createScheduleTaskTool(createPiTool, input.scheduleTask)]
      : []),
    ...(input.allowRenameSymbol
      ? [createRenameSymbolTool(createPiTool, options)]
      : []),
    createInspectImagesTool(createPiTool, input.plannerModelId),
  ];
  return tools.filter((tool) => tool !== undefined && tool !== null);
}

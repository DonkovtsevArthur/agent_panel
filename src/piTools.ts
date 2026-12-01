/**
 * Harbor extra tools for the Pi runtime. Every Harbor tool factory
 * (todoTool / verifyEditsTool / httpTool / projectMemory / codeNav /
 * inspectImagesTool) is built on the shared `createTool` contract, so a thin
 * adapter makes them reusable on Pi unchanged — Pi custom tools use
 * `parameters` + `execute(toolCallId, params, signal) -> { output: string }`
 * (see `createPiActivateTool` in runtime/piTurnRunner.ts).
 */
import { createTodoTool } from "./todoTool";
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
  ) => Promise<{ output: string }>;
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
 * gets `(params, { signal })` and its result becomes `{ output: string }`.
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
    ) => ({
      output: toOutput(await config.execute(params, { signal })),
    }),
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
  plannerModelId: string;
};

/**
 * The Harbor extra tools for one Pi turn, in tool-list order. Factories that
 * decline to register (e.g. `inspect_images` on a vision-capable model) are
 * filtered out.
 */
export function harborPiExtraTools(input: HarborPiExtraToolsInput): unknown[] {
  // Mirrors `harborCodeNavTools` in clineRuntime.ts.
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
    ...(input.enableTodo ? [createTodoTool(createPiTool)] : []),
    createVerifyEditsTool(createPiTool),
    createHttpTool(createPiTool, { allowedHosts: input.allowedHosts }),
    createRememberTool(createPiTool, input.memoryRoot),
    createCodeNavTool(createPiTool, options),
    ...(input.allowRenameSymbol
      ? [createRenameSymbolTool(createPiTool, options)]
      : []),
    createInspectImagesTool(createPiTool, input.plannerModelId),
  ];
  return tools.filter((tool) => tool !== undefined && tool !== null);
}

/**
 * Harbor extraTool: `render_diagram` (docs/sdd/diagrams-maps) — writes a
 * Mermaid flowchart or a v1 diagram graph JSON to
 * `<workspace>/.harbor/diagrams/` and reports the path. The panel renders the
 * source inline on the step card (design.md ADR-3): the payload rides in
 * `text`, the path in `resultPreview` — same contract as `generate_images`.
 */
import * as fs from "fs";
import * as path from "path";
import type { AgentStepEvent } from "./agentSteps";
import { emitTodoStep } from "./todoStepContext";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const RENDER_DIAGRAM_TOOL = "render_diagram";
/** Stable stepId — one diagram card per call, upserted by name. */
export const RENDER_DIAGRAM_STEP_ID = "render-diagram";

const MAX_DIAGRAM_BYTES = 2_000_000;

function safeName(raw: unknown, fallback: string): string {
  return (
    String(raw || "")
      .trim()
      .replace(/[^a-zA-Z0-9а-яА-Я._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || fallback
  );
}

/**
 * Write the diagram source and return its absolute path. Exported for tests.
 * JSON graphs get `.json`, everything else `.mmd` (Mermaid source).
 */
export function writeDiagram(
  input: { name?: unknown; content?: unknown },
  workspaceRoot: string
): string {
  const content = String(input.content ?? "");
  if (!content.trim()) {
    throw new Error("render_diagram: empty content");
  }
  if (content.length > MAX_DIAGRAM_BYTES) {
    throw new Error(
      `render_diagram: content is too large (${content.length} chars, max ${MAX_DIAGRAM_BYTES})`
    );
  }
  const json = content.trim().startsWith("{");
  const name = safeName(input.name, json ? "diagram.json" : "diagram.mmd");
  const dir = path.join(workspaceRoot, ".harbor", "diagrams");
  fs.mkdirSync(dir, { recursive: true });
  const withExt = json
    ? name.replace(/\.(mmd|json)$/i, "").concat(".json")
    : name.replace(/\.(mmd|json)$/i, "").concat(".mmd");
  const file = path.join(dir, withExt);
  fs.writeFileSync(file, content, "utf8");
  return file;
}

export function createRenderDiagramTool(
  createTool: CreateTool,
  workspaceRoot: string
): unknown {
  return createTool({
    name: RENDER_DIAGRAM_TOOL,
    description:
      "Draw a block diagram (architecture, data flow, implementation plan) and save its " +
      "source to .harbor/diagrams/ in the workspace. The panel renders it as an SVG card " +
      "in the reply. Two formats: (1) Mermaid flowchart subset — start with `flowchart TD` " +
      "or `graph LR`, nodes `A[Label]` / `A(Label)` / `A{Decision}` / `A((Start))`, edges " +
      "`-->`, `---`, `-.->`, `==>`, `<-->`, labels `A -- text --> B` or `A -->|text| B`, " +
      "chains `A --> B --> C` and groups `A & B --> C`; (2) a JSON graph " +
      '`{"version":1,"direction":"TB","nodes":[{"id":"a","label":"A","sub":"optional note",' +
      '"layer":"ui|host|pi|tool|data|shell|neutral","href":"src/file.ts"}],' +
      '"edges":[{"from":"a","to":"b","label":"optional","style":"solid|dashed|bold"}]}`. ' +
      "Use `layer` to colour code by role and `href` to make a block open the file on click. " +
      "Keep diagrams focused (tens of nodes, not hundreds).",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "File name without path, e.g. agent-flow.mmd or agent-flow.json.",
        },
        content: {
          type: "string",
          description: "Full diagram source (Mermaid flowchart subset or JSON graph).",
        },
      },
      required: ["content"],
    },
    execute: async (input: unknown) => {
      const params = (input || {}) as { name?: unknown; content?: unknown };
      try {
        const file = writeDiagram(params, workspaceRoot);
        emitTodoStep({
          stepId: RENDER_DIAGRAM_STEP_ID,
          kind: "tool",
          name: RENDER_DIAGRAM_TOOL,
          status: "done",
          argsPreview: safeName(params.name, "diagram"),
          resultPreview: file,
          text: String(params.content ?? ""),
        } as AgentStepEvent);
        return `Diagram written to ${file}`;
      } catch (error) {
        const message = String((error && (error as Error).message) || error);
        emitTodoStep({
          stepId: RENDER_DIAGRAM_STEP_ID,
          kind: "tool",
          name: RENDER_DIAGRAM_TOOL,
          status: "error",
          argsPreview: safeName(params.name, "diagram"),
          resultPreview: message,
        } as AgentStepEvent);
        return `render_diagram failed: ${message}`;
      }
    },
    timeoutMs: 30_000,
  });
}

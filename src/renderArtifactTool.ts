/**
 * Harbor extraTool: `render_artifact` (PI-Desktop Canvas / md-document parity) —
 * writes an HTML or Markdown artifact to `<workspace>/.harbor/artifacts/` and
 * reports the path; the panel offers an «open» button (host `openFile`, same
 * handoff as the plan card's «open Plan.md»).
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

export const RENDER_ARTIFACT_TOOL = "render_artifact";
/** Stable stepId — one artifact card per call, upserted by name. */
export const RENDER_ARTIFACT_STEP_ID = "render-artifact";

const MAX_ARTIFACT_BYTES = 2_000_000;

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
 * Write the artifact and return its absolute path. Exported for tests.
 * `kind` decides the extension: `html` (default) or `markdown`.
 */
export function writeArtifact(
  input: { name?: unknown; kind?: unknown; content?: unknown },
  workspaceRoot: string
): string {
  const content = String(input.content ?? "");
  if (!content.trim()) {
    throw new Error("render_artifact: empty content");
  }
  if (content.length > MAX_ARTIFACT_BYTES) {
    throw new Error(
      `render_artifact: content is too large (${content.length} chars, max ${MAX_ARTIFACT_BYTES})`
    );
  }
  const kind = String(input.kind || "html").toLowerCase();
  const markdown = kind === "markdown" || kind.startsWith("md");
  const name = safeName(input.name, markdown ? "artifact.md" : "artifact.html");
  const dir = path.join(workspaceRoot, ".harbor", "artifacts");
  fs.mkdirSync(dir, { recursive: true });
  const withExt = markdown
    ? name.replace(/\.html?$/i, "").concat(".md")
    : name.replace(/\.md$/i, "").concat(".html");
  const file = path.join(dir, withExt);
  fs.writeFileSync(file, content, "utf8");
  return file;
}

export function createRenderArtifactTool(
  createTool: CreateTool,
  workspaceRoot: string
): unknown {
  return createTool({
    name: RENDER_ARTIFACT_TOOL,
    description:
      "Write an HTML or Markdown artifact (report page, dashboard, document) to " +
      ".harbor/artifacts/ in the workspace and return its path. The user can open " +
      "it from the message card. Use for standalone documents the user wants to " +
      "look at, not for source files.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "File name without path, e.g. report.html or report.md.",
        },
        kind: {
          type: "string",
          enum: ["html", "markdown"],
          description: "Artifact type (default html).",
        },
        content: {
          type: "string",
          description: "Full artifact content (HTML or Markdown).",
        },
      },
      required: ["name", "content"],
    },
    execute: async (input: unknown) => {
      const params = (input || {}) as {
        name?: unknown;
        kind?: unknown;
        content?: unknown;
      };
      try {
        const file = writeArtifact(params, workspaceRoot);
        emitTodoStep({
          stepId: RENDER_ARTIFACT_STEP_ID,
          kind: "tool",
          name: RENDER_ARTIFACT_TOOL,
          status: "done",
          argsPreview: safeName(params.name, "artifact"),
          resultPreview: file,
        });
        return `Artifact written to ${file}`;
      } catch (error) {
        const message = String((error && (error as Error).message) || error);
        emitTodoStep({
          stepId: RENDER_ARTIFACT_STEP_ID,
          kind: "tool",
          name: RENDER_ARTIFACT_TOOL,
          status: "error",
          argsPreview: safeName(params.name, "artifact"),
          resultPreview: message,
        });
        return `render_artifact failed: ${message}`;
      }
    },
    timeoutMs: 30_000,
  });
}

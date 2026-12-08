/**
 * `contributes.tools` with `run.openapi`: one declared row expands into one
 * HTTP tool per OpenAPI operation (paths × methods). The spec is a local JSON
 * file inside the plugin (no YAML, no remote fetch — expansion happens
 * synchronously when the tool list is built).
 *
 * Request bodies: top-level properties of the JSON schema become input fields
 * and a `run.http.body` template built from them (`$field` substitution).
 */
import * as fs from "fs";
import * as path from "path";
import type { PluginToolContribution, PluginToolRun } from "./manifest";

export type PluginToolWithOwner = PluginToolContribution & { pluginId: string };

const HTTP_METHODS = [
  "get",
  "put",
  "post",
  "delete",
  "patch",
  "head",
  "options",
] as const;

const NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
const DESCRIPTION_CAP = 600;

function slugName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

function operationToolName(base: string, id: string): string {
  const full = `${base}_${slugName(id)}`.slice(0, 64).replace(/_+$/g, "");
  return NAME_RE.test(full) ? full : base;
}

function schemaType(prop: unknown): string {
  const type = String((prop as { type?: unknown })?.type || "string");
  return type === "integer" || type === "number" || type === "boolean"
    ? type
    : "string";
}

/** Body template + merged input fields for a JSON request body. */
function bodyFromSchema(schema: any): {
  template?: string;
  properties: Record<string, unknown>;
  required: string[];
} {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  const source = schema && typeof schema === "object" ? schema.properties : undefined;
  if (!source || typeof source !== "object") {
    return { properties, required };
  }
  const parts: string[] = [];
  for (const [key, prop] of Object.entries(source as Record<string, unknown>)) {
    const name = String(key).replace(/[^a-zA-Z0-9_]/g, "_");
    const type = schemaType(prop);
    properties[name] = {
      type,
      description: String((prop as { description?: unknown })?.description || "").slice(0, 200),
    };
    parts.push(
      type === "string" ? `"${key}": "$${name}"` : `"${key}": $${name}`
    );
  }
  for (const key of Array.isArray(schema.required) ? schema.required : []) {
    const name = String(key).replace(/[^a-zA-Z0-9_]/g, "_");
    if (properties[name]) {
      required.push(name);
    }
  }
  return {
    template: parts.length ? `{${parts.join(", ")}}` : undefined,
    properties,
    required,
  };
}

function readSpec(specPath: string): any {
  try {
    return JSON.parse(fs.readFileSync(specPath, "utf8"));
  } catch (error) {
    const message = String((error && (error as Error).message) || error);
    throw new Error(`cannot read OpenAPI spec ${specPath}: ${message}`);
  }
}

/**
 * Expand one `run.openapi` row into HTTP tool rows. Throws when the spec is
 * unreadable — the plugin's error list surfaces it (Settings → Plugins).
 */
export function expandOpenApiTool(
  tool: PluginToolWithOwner,
  pluginDir: string
): PluginToolWithOwner[] {
  const run = tool.run;
  if (run.kind !== "openapi") {
    return [tool];
  }
  const specPath = path.isAbsolute(run.spec)
    ? run.spec
    : path.join(pluginDir, run.spec);
  const doc = readSpec(specPath);
  const server = String(
    (Array.isArray(doc?.servers) ? doc.servers[0]?.url : "") || ""
  ).replace(/\/+$/, "");
  const wanted = new Set((run.operations || []).map((op) => String(op)));
  const out: PluginToolWithOwner[] = [];
  for (const [pathKey, pathItem] of Object.entries(
    (doc?.paths && typeof doc.paths === "object" ? doc.paths : {}) as Record<string, any>
  )) {
    for (const method of HTTP_METHODS) {
      const op = pathItem && typeof pathItem === "object" ? pathItem[method] : undefined;
      if (!op || typeof op !== "object") {
        continue;
      }
      const operationId = String(op.operationId || `${method}_${pathKey}`);
      if (
        wanted.size > 0 &&
        !wanted.has(operationId) &&
        !wanted.has(`${method.toUpperCase()} ${pathKey}`)
      ) {
        continue;
      }
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const param of Array.isArray(op.parameters) ? op.parameters : []) {
        const name = String(param?.name || "").replace(/[^a-zA-Z0-9_]/g, "_");
        if (!name) {
          continue;
        }
        properties[name] = {
          type: schemaType(param?.schema),
          description: String(
            `${param?.in || "parameter"}${param?.description ? `: ${param.description}` : ""}`
          ).slice(0, 200),
        };
        if (param?.required === true) {
          required.push(name);
        }
      }
      const jsonSchema =
        op.requestBody?.content?.["application/json"]?.schema || undefined;
      const body = bodyFromSchema(jsonSchema);
      Object.assign(properties, body.properties);
      required.push(...body.required);
      out.push({
        ...tool,
        name: operationToolName(tool.name, operationId),
        description: String(
          `${op.summary || operationId}${op.description ? ` — ${op.description}` : ""}`
        ).slice(0, DESCRIPTION_CAP),
        inputSchema: {
          type: "object",
          properties,
          ...(required.length ? { required } : {}),
        },
        run: {
          kind: "http",
          method: method.toUpperCase(),
          url: `${server}${pathKey.replace(/\{([^}]+)\}/g, (_m, p1: string) => `$${p1}`)}`,
          ...(body.template ? { body: body.template } : {}),
        } satisfies PluginToolRun,
        args: [],
        env: {},
      });
    }
  }
  return out;
}

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  normalizePluginSettings,
  normalizePluginTool,
} = require("../out/plugins/manifest.js");
const { expandOpenApiTool } = require("../out/plugins/openapiTools.js");

function tmpPluginDir(spec) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-openapi-"));
  fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(spec), "utf8");
  return dir;
}

const SPEC = {
  openapi: "3.0.0",
  servers: [{ url: "https://api.example.com/v1" }],
  paths: {
    "/pets/{petId}": {
      get: {
        operationId: "getPet",
        summary: "Get one pet",
        parameters: [
          {
            name: "petId",
            in: "path",
            required: true,
            schema: { type: "integer" },
            description: "Pet id",
          },
        ],
      },
      patch: {
        operationId: "updatePet",
        summary: "Update a pet",
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  age: { type: "integer" },
                },
                required: ["name"],
              },
            },
          },
        },
      },
    },
  },
};

test("normalizePluginTool accepts run.openapi and its operations filter", () => {
  const { tool, error } = normalizePluginTool({
    name: "petstore",
    description: "Petstore API",
    run: { openapi: { spec: "spec.json", operations: ["getPet"] } },
  });
  assert.equal(error, undefined);
  assert.equal(tool.run.kind, "openapi");
  assert.equal(tool.run.spec, "spec.json");
  assert.deepEqual(tool.run.operations, ["getPet"]);

  const missing = normalizePluginTool({
    name: "petstore",
    description: "Petstore API",
    run: { openapi: {} },
  });
  assert.match(String(missing.error), /openapi\.spec is required/);
});

test("normalizePluginSettings accepts file and multi field types", () => {
  const { settings, error } = normalizePluginSettings({
    fields: [
      { id: "spec", label: "Spec file", type: "file" },
      { id: "notes", label: "Notes", type: "multi" },
    ],
  });
  assert.equal(error, undefined);
  assert.deepEqual(
    settings.fields.map((f) => f.type),
    ["file", "multi"]
  );

  const bad = normalizePluginSettings({
    fields: [{ id: "x", label: "X", type: "colorpicker" }],
  });
  assert.ok(bad.error);
});

test("expandOpenApiTool turns one row into one HTTP tool per operation", () => {
  const dir = tmpPluginDir(SPEC);
  const rows = expandOpenApiTool(
    {
      name: "petstore",
      description: "Petstore API",
      inputSchema: {},
      run: { kind: "openapi", spec: "spec.json" },
      args: [],
      env: {},
      pluginId: "demo",
    },
    dir
  );
  assert.deepEqual(
    rows.map((r) => r.name).sort(),
    ["petstore_getpet", "petstore_updatepet"]
  );
  const get = rows.find((r) => r.name === "petstore_getpet");
  assert.equal(get.run.kind, "http");
  assert.equal(get.run.method, "GET");
  assert.equal(get.run.url, "https://api.example.com/v1/pets/$petId");
  assert.equal(get.inputSchema.required.includes("petId"), true);

  const patch = rows.find((r) => r.name === "petstore_updatepet");
  assert.equal(patch.run.method, "PATCH");
  assert.match(patch.run.body, /"name": "\$name"/);
  assert.match(patch.run.body, /"age": \$age/);
  assert.deepEqual(patch.inputSchema.required, ["name"]);
  assert.ok(patch.inputSchema.properties.age);
});

test("expandOpenApiTool honors the operations filter", () => {
  const dir = tmpPluginDir(SPEC);
  const rows = expandOpenApiTool(
    {
      name: "petstore",
      description: "Petstore API",
      inputSchema: {},
      run: {
        kind: "openapi",
        spec: "spec.json",
        operations: ["GET /pets/{petId}"],
      },
      args: [],
      env: {},
      pluginId: "demo",
    },
    dir
  );
  assert.deepEqual(rows.map((r) => r.name), ["petstore_getpet"]);
});

test("expandOpenApiTool throws on an unreadable spec", () => {
  const dir = tmpPluginDir(SPEC);
  assert.throws(
    () =>
      expandOpenApiTool(
        {
          name: "petstore",
          description: "Petstore API",
          inputSchema: {},
          run: { kind: "openapi", spec: "missing.json" },
          args: [],
          env: {},
          pluginId: "demo",
        },
        dir
      ),
    /cannot read OpenAPI spec/
  );
});

test("non-openapi rows pass through unchanged", () => {
  const row = {
    name: "deploy_status",
    description: "status",
    inputSchema: {},
    run: { kind: "http", method: "GET", url: "https://api.example.com/status" },
    args: [],
    env: {},
    pluginId: "demo",
  };
  assert.deepEqual(expandOpenApiTool(row, "/tmp"), [row]);
});

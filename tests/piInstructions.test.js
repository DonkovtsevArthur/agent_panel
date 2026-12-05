const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  discoverAppendSystemPromptFile,
  harborPiAgentDir,
  instructionFingerprint,
  instructionSourceContent,
} = require("../out/piInstructions.js");

/** Temp workspace + agent dir with the requested instruction files. */
function fixture({ projectText, globalText, homeDir } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-pi-instructions-"));
  const workspaceRoot = path.join(root, "workspace");
  const agentDir = path.join(root, "agent-dir");
  fs.mkdirSync(workspaceRoot, { recursive: true });
  fs.mkdirSync(agentDir, { recursive: true });
  const projectPath = path.join(workspaceRoot, ".pi", "APPEND_SYSTEM.md");
  const globalPath = path.join(agentDir, "APPEND_SYSTEM.md");
  if (projectText !== undefined) {
    fs.mkdirSync(path.dirname(projectPath), { recursive: true });
    fs.writeFileSync(projectPath, projectText, "utf8");
  }
  if (globalText !== undefined) {
    fs.writeFileSync(globalPath, globalText, "utf8");
  }
  return { root, workspaceRoot, agentDir, projectPath, globalPath, homeDir };
}

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test("harborPiAgentDir: ~/.harbor/pi-agent", () => {
  assert.equal(
    harborPiAgentDir("/home/dev"),
    path.join("/home/dev", ".harbor", "pi-agent")
  );
});

test("discovery: trusted project copy wins over the agent-dir copy", () => {
  const fx = fixture({ projectText: "project", globalText: "global" });
  try {
    assert.equal(
      discoverAppendSystemPromptFile({
        workspaceRoot: fx.workspaceRoot,
        agentDir: fx.agentDir,
        isTrusted: true,
      }),
      fx.projectPath
    );
  } finally {
    cleanup(fx.root);
  }
});

test("discovery: untrusted workspace falls back to the agent-dir copy", () => {
  const fx = fixture({ projectText: "project", globalText: "global" });
  try {
    assert.equal(
      discoverAppendSystemPromptFile({
        workspaceRoot: fx.workspaceRoot,
        agentDir: fx.agentDir,
        isTrusted: false,
      }),
      fx.globalPath
    );
  } finally {
    cleanup(fx.root);
  }
});

test("discovery: missing trust API (undefined) counts as trusted", () => {
  const fx = fixture({ projectText: "project", globalText: "global" });
  try {
    assert.equal(
      discoverAppendSystemPromptFile({
        workspaceRoot: fx.workspaceRoot,
        agentDir: fx.agentDir,
      }),
      fx.projectPath
    );
  } finally {
    cleanup(fx.root);
  }
});

test("discovery: exactly one winner — copies are never merged", () => {
  const fx = fixture({ projectText: "project", globalText: "global" });
  try {
    const found = discoverAppendSystemPromptFile({
      workspaceRoot: fx.workspaceRoot,
      agentDir: fx.agentDir,
      isTrusted: true,
    });
    assert.equal(found, fx.projectPath);
    assert.notEqual(found, fx.globalPath);
  } finally {
    cleanup(fx.root);
  }
});

test("discovery: no workspace root → agent-dir copy only", () => {
  const fx = fixture({ projectText: "project", globalText: "global" });
  try {
    assert.equal(
      discoverAppendSystemPromptFile({
        agentDir: fx.agentDir,
        isTrusted: true,
      }),
      fx.globalPath
    );
  } finally {
    cleanup(fx.root);
  }
});

test("discovery: no files at all → undefined", () => {
  const fx = fixture({});
  try {
    assert.equal(
      discoverAppendSystemPromptFile({
        workspaceRoot: fx.workspaceRoot,
        agentDir: fx.agentDir,
        isTrusted: true,
      }),
      undefined
    );
  } finally {
    cleanup(fx.root);
  }
});

test("instructionSourceContent: existing path is read as a file", () => {
  const fx = fixture({ globalText: "## Rules\nBatch tool calls." });
  try {
    assert.equal(
      instructionSourceContent(fx.globalPath),
      "## Rules\nBatch tool calls."
    );
  } finally {
    cleanup(fx.root);
  }
});

test("instructionSourceContent: anything else stays inline text", () => {
  const text = "# Inline rules\nKeep answers short.";
  assert.equal(instructionSourceContent(text), text);
  assert.equal(instructionSourceContent(""), "");
});

test("instructionFingerprint: stable for identical payloads", () => {
  const fx = fixture({ globalText: "same content" });
  try {
    const parts = [fx.globalPath, "harbor rules"];
    assert.equal(instructionFingerprint(parts), instructionFingerprint(parts));
  } finally {
    cleanup(fx.root);
  }
});

test("instructionFingerprint: changes when the instruction file changes", () => {
  const fx = fixture({ globalText: "before" });
  try {
    const before = instructionFingerprint([fx.globalPath]);
    fs.writeFileSync(fx.globalPath, "after", "utf8");
    const after = instructionFingerprint([fx.globalPath]);
    assert.notEqual(before, after);
  } finally {
    cleanup(fx.root);
  }
});

test("instructionFingerprint: changes when Harbor rules change", () => {
  const base = instructionFingerprint(["file-rules"]);
  assert.notEqual(base, instructionFingerprint(["file-rules", "extra rules"]));
  assert.notEqual(base, instructionFingerprint(["other-rules"]));
});

test("instructionFingerprint: order matters (addendum precedes Harbor rules)", () => {
  assert.notEqual(
    instructionFingerprint(["a", "b"]),
    instructionFingerprint(["b", "a"])
  );
});

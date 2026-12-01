const test = require("node:test");
const assert = require("node:assert/strict");

const {
  harborBlockedToolCallReason,
  setHarborGitGuardAllowShellGit,
  setHarborGitGuardChatUserTexts,
  setHarborGitGuardUserText,
} = require("../out/gitCommandGuardExtension.js");

/** Defaults of one Harbor turn: nothing explicitly requested, shell git off. */
function turn({ userText = "", chatUserTexts = [], allowShellGit = false } = {}) {
  setHarborGitGuardUserText(userText);
  setHarborGitGuardChatUserTexts(chatUserTexts);
  setHarborGitGuardAllowShellGit(allowShellGit);
}

test("Pi bash: git commit / push / broad stage and discard are blocked", () => {
  for (const command of [
    "git commit -m 'msg'",
    "git push",
    "git add .",
    "git add --all",
    "git commit -am 'msg'",
    "git restore .",
    "git clean -fd",
    "git reset --hard",
  ]) {
    turn({ userText: "сделай фичу" });
    const reason = harborBlockedToolCallReason("bash", { command });
    assert.ok(reason, `должно быть заблокировано: ${command}`);
    assert.match(reason, /Command not executed/);
  }
});

test("Pi bash: ordinary commands pass", () => {
  turn({ userText: "сделай фичу" });
  for (const command of [
    "npm test",
    "git status",
    "git diff",
    "git add src/a.ts",
    "git log --oneline",
  ]) {
    assert.equal(
      harborBlockedToolCallReason("bash", { command }),
      undefined,
      command
    );
  }
});

test("Pi bash: multi-line scripts are checked line by line", () => {
  turn({ userText: "сделай фичу" });
  const reason = harborBlockedToolCallReason("bash", {
    command: "cd packages\ngit commit -m 'sneaky'",
  });
  assert.ok(reason, "git commit на второй строке скрипта должен блокироваться");
});

test("explicit commit request + auto-approved shell lets git commit through", () => {
  turn({ userText: "закоммить изменения", allowShellGit: true });
  assert.equal(
    harborBlockedToolCallReason("bash", { command: "git commit -m 'msg'" }),
    undefined
  );
});

test("explicit push request in the chat lets git push through on auto-approve", () => {
  turn({
    userText: "и запушь",
    chatUserTexts: ["давай запушим"],
    allowShellGit: true,
  });
  assert.equal(
    harborBlockedToolCallReason("bash", { command: "git push" }),
    undefined
  );
});

test("broad staging stays blocked even when shell git is auto-approved", () => {
  turn({ userText: "запушь", allowShellGit: true });
  assert.ok(harborBlockedToolCallReason("bash", { command: "git add -A" }));
});

test("Cline-shaped run_commands input is guarded too", () => {
  turn({ userText: "сделай фичу" });
  assert.ok(
    harborBlockedToolCallReason("run_commands", {
      commands: ["npm test", "git push"],
    })
  );
});

test("non-shell tools and empty input are never blocked by the git guard", () => {
  turn({ userText: "сделай фичу" });
  assert.equal(harborBlockedToolCallReason("read", { command: "git push" }), undefined);
  assert.equal(harborBlockedToolCallReason("edit", { path: ".git/config" }), undefined);
  assert.equal(harborBlockedToolCallReason("bash", {}), undefined);
});

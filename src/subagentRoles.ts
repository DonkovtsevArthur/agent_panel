/**
 * Sub-agent roles (`spawn_agent` with `role`) — mirrors the PI-Desktop
 * delegation roles (explorer / code-reviewer / test-runner / fixer /
 * ui-designer): each role pins the child session's tool policy and prepends a
 * short brief to the task. Pure and vscode-free (tests/subagentRoles.test.js).
 */

export const SUBAGENT_ROLE_IDS = [
  "explorer",
  "code-reviewer",
  "test-runner",
  "fixer",
  "ui-designer",
] as const;

export type SubagentRoleId = (typeof SUBAGENT_ROLE_IDS)[number];

export interface SubagentRolePolicy {
  /** Child cannot edit/write files. */
  readonly: boolean;
  /** Child may run the shell (test-runner runs tests, fixer/ui-designer build). */
  allowShell: boolean;
  /** Short role brief prepended to the delegated task. */
  brief: string;
}

const ROLE_POLICIES: Record<SubagentRoleId, SubagentRolePolicy> = {
  explorer: {
    readonly: true,
    allowShell: false,
    brief:
      "Role: explorer — search and report only. Find files, symbols and answers " +
      "to «where is X / how does Y work», then report the conclusion with file " +
      "references. Do not edit files and do not run shell commands.",
  },
  "code-reviewer": {
    readonly: true,
    allowShell: false,
    brief:
      "Role: code-reviewer — review the given code or change for defects: " +
      "correctness, edge cases, missing tests. Report findings only; do not edit " +
      "files and do not run shell commands.",
  },
  "test-runner": {
    readonly: true,
    allowShell: true,
    brief:
      "Role: test-runner — run the requested test or build command and report " +
      "what failed and why. You may run shell commands, but never edit files.",
  },
  fixer: {
    readonly: false,
    allowShell: true,
    brief:
      "Role: fixer — implement the described change in the named files, keep the " +
      "diff focused, then verify it (compile / tests) as the task asks.",
  },
  "ui-designer": {
    readonly: false,
    allowShell: true,
    brief:
      "Role: ui-designer — design and implement the interface described in the " +
      "task, inspect the result in the browser preview and iterate on the " +
      "visuals until they match the brief.",
  },
};

export function isSubagentRole(value: unknown): value is SubagentRoleId {
  return (
    typeof value === "string" &&
    (SUBAGENT_ROLE_IDS as readonly string[]).includes(value)
  );
}

/** Tool policy of a role; `undefined` when the role is absent/unknown. */
export function subagentRolePolicy(
  role: unknown
): SubagentRolePolicy | undefined {
  return isSubagentRole(role) ? ROLE_POLICIES[role] : undefined;
}

/** Schema fragment for the `spawn_agent` input (`role` is optional). */
export function subagentRoleSchemaEnum(): string[] {
  return [...SUBAGENT_ROLE_IDS];
}

/**
 * AsyncLocalStorage boundary of a spawned sub-agent session. The child runs
 * inside the parent turn's ALS scopes (the tool call executes in the parent's
 * prompt context), so without this wrapper child tools would emit into the
 * parent's todo/suggestion cards, share its edited-paths set and see its
 * vision attachments (FR-ISO-02).
 */
import type { AgentStepEvent } from "./agentSteps";
import { withInspectableImages } from "./inspectImagesContext";
import { withTodoStepEmitter } from "./todoStepContext";
import { withTurnEditedPaths } from "./verifyEditsTool";

export function withChildTurnScope<T>(
  _agentId: string,
  emitChildStep: (step: AgentStepEvent) => void,
  fn: () => Promise<T>
): Promise<T> {
  return withTodoStepEmitter(emitChildStep, () =>
    withTurnEditedPaths(new Set<string>(), () =>
      withInspectableImages([], () => fn())
    )
  );
}

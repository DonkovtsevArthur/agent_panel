/**
 * «Harbor Agent Timing» output channel: one `[turn]` line per agent turn with
 * the phase breakdown (`TurnTiming`), so send → first token latency can be
 * read off real chats.
 *
 * The vscode import is lazy and guarded: headless hosts (JetBrains sidecar)
 * and unit tests load this module fine and simply drop the log line.
 */
import type { TurnRequestParams, TurnTiming } from "./turnTiming";
import { formatTurnRequestParams } from "./turnTiming";

type LineSink = { appendLine: (line: string) => void };

let channel: LineSink | undefined;
let channelFailed = false;

function timingChannel(): LineSink | undefined {
  if (channel || channelFailed) {
    return channel;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vscode = require("vscode") as {
      window: { createOutputChannel: (name: string) => LineSink };
    };
    channel = vscode.window.createOutputChannel("Harbor Agent Timing");
    return channel;
  } catch {
    // Headless host without the vscode API — timing stays diagnostics-only.
    channelFailed = true;
    return undefined;
  }
}

/** Flush one turn's phase breakdown to the timing channel. */
export function logTurnTiming(chatId: string, timing: TurnTiming): void {
  try {
    const out = timingChannel();
    if (!out) {
      return;
    }
    const id = chatId ? ` chat=${String(chatId).slice(0, 12)}` : "";
    out.appendLine(`[turn]${id} ${timing.summary()}`);
    for (const line of timing.toolLines()) {
      out.appendLine(`[turn]   ${line}`);
    }
  } catch {
    // Diagnostics only — never fatal.
  }
}

/** Log the effective model request params at turn start (same channel). */
export function logTurnRequestParams(
  chatId: string,
  params: TurnRequestParams
): void {
  try {
    const out = timingChannel();
    if (!out) {
      return;
    }
    const id = chatId ? ` chat=${String(chatId).slice(0, 12)}` : "";
    out.appendLine(`[turn]${id} request ${formatTurnRequestParams(params)}`);
  } catch {
    // Diagnostics only — never fatal.
  }
}

/** One ad-hoc diagnostics line (proxy latency, MCP wait, …). */
export function logTimingLine(line: string): void {
  try {
    timingChannel()?.appendLine(line);
  } catch {
    // Diagnostics only — never fatal.
  }
}

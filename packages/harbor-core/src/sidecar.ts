import { StringDecoder } from "node:string_decoder";
import type {
  SidecarNotification,
  SidecarRequest,
  SidecarResponse,
} from "./protocol";
import { HarborCore, type TurnRunner } from "./harborCore";
import {
  createMemorySecrets,
  createMemorySettings,
  type HarborHostPorts,
} from "./ports";
import {
  createFileSessionStore,
  defaultIdeaHarborSessionPath,
  migrateLegacySessionFile,
  sharedSessionPath,
} from "./sessionFileStore";

export interface SidecarOptions {
  ports?: HarborHostPorts;
  turnRunner?: TurnRunner;
  workspaceRoot?: string;
  /** When true (default), read JSON-RPC frames from process.stdin. */
  stdio?: boolean;
  /** Input stream override (tests). `stdio: false` skips input wiring. */
  input?: NodeJS.ReadableStream;
  /** Output stream override (tests); defaults to process.stdout. */
  output?: NodeJS.WritableStream;
  /** Exit hook used by graceful shutdown; defaults to process.exit. */
  exit?: (code: number) => void;
  /** Maximum accepted JSON-RPC line length (default 64 MiB). */
  maxLineLength?: number;
}

/** Default frame limit: 64 MiB per line — long enough for session stores. */
export const DEFAULT_MAX_LINE_LENGTH = 64 * 1024 * 1024;

export interface LineFramerOptions {
  /** Maximum accepted line length in characters. */
  maxLineLength?: number;
  /** Called once per oversized line after its buffer is dropped. */
  onOverflow?: (info: { maxLineLength: number }) => void;
}

/**
 * Newline-delimited JSON frame parser.
 *
 * Chunks are accumulated as parts and joined once per complete line, so a
 * large line arriving in many chunks costs O(n) total instead of O(n²) from
 * re-slicing the buffer on every chunk. An oversized line drops its buffer and
 * discards the remainder of that line instead of growing memory without bound.
 */
export class LineFramer {
  private readonly maxLineLength: number;
  private readonly onOverflow?: (info: { maxLineLength: number }) => void;
  private parts: string[] = [];
  private buffered = 0;
  private discarding = false;

  constructor(options: LineFramerOptions = {}) {
    this.maxLineLength = Math.max(1, options.maxLineLength ?? DEFAULT_MAX_LINE_LENGTH);
    this.onOverflow = options.onOverflow;
  }

  /** Characters of one incomplete line currently buffered (0 when idle). */
  bufferedLength(): number {
    return this.buffered;
  }

  /** Feed a chunk; returns the complete non-empty lines it finished. */
  push(chunk: string): string[] {
    const lines: string[] = [];
    let start = 0;
    while (start < chunk.length) {
      const nl = chunk.indexOf("\n", start);
      const end = nl < 0 ? chunk.length : nl;
      if (this.discarding) {
        if (nl >= 0) {
          this.discarding = false;
        }
      } else if (this.buffered + (end - start) > this.maxLineLength) {
        // Oversized line: drop what we have and discard the rest of this line.
        this.parts = [];
        this.buffered = 0;
        this.discarding = nl < 0;
        this.onOverflow?.({ maxLineLength: this.maxLineLength });
      } else {
        if (end > start) {
          this.parts.push(chunk.slice(start, end));
          this.buffered += end - start;
        }
        if (nl >= 0) {
          const line = this.parts.join("").trim();
          this.parts = [];
          this.buffered = 0;
          if (line) {
            lines.push(line);
          }
        }
      }
      if (nl < 0) {
        break;
      }
      start = nl + 1;
    }
    return lines;
  }
}

export interface FrameWriter {
  /** Enqueue one JSON-RPC frame (ordered, backpressure-aware). Never rejects. */
  write(obj: SidecarResponse | SidecarNotification): Promise<void>;
  /** Resolves once every queued frame is written and the stream is flushed. */
  flush(): Promise<void>;
  /** Frames still waiting to be written. */
  pending(): number;
}

/**
 * Ordered JSON-RPC frame writer.
 *
 * Frames are queued and only the next one is handed to the stream once the
 * previous write settled — when `write()` returns `false` (slow Kotlin reader)
 * the queue waits for `drain` instead of accumulating token deltas in memory.
 */
export function createFrameWriter(output: NodeJS.WritableStream): FrameWriter {
  let tail: Promise<void> = Promise.resolve();
  let queued = 0;

  const send = (payload: string): Promise<void> =>
    new Promise<void>((resolve) => {
      try {
        const ok = output.write(payload);
        if (ok) {
          resolve();
          return;
        }
        // Backpressure: hold the next frame until the consumer drains.
        output.once("drain", () => resolve());
      } catch {
        resolve();
      }
    });

  const write = (obj: SidecarResponse | SidecarNotification): Promise<void> => {
    let payload: string;
    try {
      payload = `${JSON.stringify(obj)}\n`;
    } catch {
      return Promise.resolve();
    }
    queued += 1;
    const task = tail.then(() => send(payload));
    tail = task.then(
      () => {
        queued -= 1;
      },
      () => {
        queued -= 1;
      }
    );
    return task;
  };

  const flush = (): Promise<void> =>
    tail.then(
      () =>
        new Promise<void>((resolve) => {
          try {
            // Zero-length write: its callback fires only after every earlier
            // chunk has been flushed out — exit must not cut a write in half.
            output.write("", () => resolve());
          } catch {
            resolve();
          }
        })
    );

  return {
    write,
    flush,
    pending: () => queued,
  };
}

export interface SidecarSession {
  core: HarborCore;
  /** Feed one raw input chunk (UTF-8 text or Buffer). */
  onChunk(chunk: string | Buffer): void;
  /** Handle one complete JSON-RPC line. */
  handleLine(line: string): Promise<void>;
  /** Enqueue one JSON-RPC frame (response or event notification). */
  write(obj: SidecarResponse | SidecarNotification): Promise<void>;
  /** Wait until all queued frames are written and flushed. */
  flush(): Promise<void>;
  /**
   * Graceful shutdown (stdin end): abort the active turn, flush queued frames,
   * then exit(0) — idempotent, never cuts a write in half and never leaves
   * dangling timers.
   */
  dispose(): Promise<void>;
  /** Characters of one incomplete input line currently buffered. */
  bufferedLength(): number;
}

function createDefaultPorts(workspaceRoot: string): HarborHostPorts {
  const sessionPath = sharedSessionPath(workspaceRoot);
  migrateLegacySessionFile(
    defaultIdeaHarborSessionPath(workspaceRoot),
    sessionPath
  );
  return {
    secrets: createMemorySecrets(),
    settings: createMemorySettings(),
    workspace: {
      cwd: () => workspaceRoot,
      async refreshPaths() {
        /* IDE host refreshes VFS via vfs.refresh notifications */
      },
    },
    session: createFileSessionStore(sessionPath),
  };
}

/**
 * Line-delimited JSON-RPC 2.0 over stdio for JetBrains Kotlin ↔ Node.
 */
export function createSidecarSession(
  options: SidecarOptions = {}
): SidecarSession {
  const workspaceRoot =
    options.workspaceRoot ||
    process.env.HARBOR_WORKSPACE ||
    process.cwd();
  const ports = options.ports ?? createDefaultPorts(workspaceRoot);
  const core = new HarborCore(ports, { turnRunner: options.turnRunner });
  const output = options.output ?? process.stdout;
  const exitProcess = options.exit ?? ((code: number) => process.exit(code));
  const writer = createFrameWriter(output);

  core.setEventHandler((event, params) => {
    void writer.write({
      jsonrpc: "2.0",
      method: event,
      params,
    });
  });

  const framer = new LineFramer({
    maxLineLength: options.maxLineLength,
    onOverflow: ({ maxLineLength }) => {
      void writer.write({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: `Parse error: line exceeds ${maxLineLength} character limit`,
        },
      });
    },
  });

  const decoder = new StringDecoder("utf8");

  const handleLine = async (line: string): Promise<void> => {
    let req: SidecarRequest | undefined;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (parsed && typeof parsed === "object") {
        req = parsed as SidecarRequest;
      }
    } catch {
      await writer.write({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      return;
    }

    if (!req || typeof req.method !== "string" || !req.method) {
      await writer.write({
        jsonrpc: "2.0",
        id: req?.id ?? null,
        error: { code: -32600, message: "Invalid Request" },
      });
      return;
    }

    // JSON-RPC notification (no id): run it, answer nothing.
    const isNotification = req.id === undefined || req.id === null;

    try {
      const result = await core.handleMethod(req.method, req.params);
      if (!isNotification) {
        await writer.write({
          jsonrpc: "2.0",
          id: req.id as string | number,
          result,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const rpcCode = (err as { rpcCode?: unknown })?.rpcCode;
      const code = typeof rpcCode === "number" ? rpcCode : -32000;
      if (!isNotification) {
        await writer.write({
          jsonrpc: "2.0",
          id: req.id as string | number,
          error: { code, message },
        });
      }
    }
  };

  const onChunk = (chunk: string | Buffer): void => {
    const text = typeof chunk === "string" ? chunk : decoder.write(chunk);
    for (const line of framer.push(text)) {
      void handleLine(line);
    }
  };

  let disposePromise: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    disposePromise ??= (async () => {
      // End the active turn with its events (`turn.idle {reason:"abort"}`)
      // instead of cutting the process mid-turn.
      core.dispose();
      await writer.flush();
      exitProcess(0);
    })();
    return disposePromise;
  };

  const input = options.input ?? (options.stdio === false ? undefined : process.stdin);
  if (input) {
    input.on("data", (chunk: string | Buffer) => onChunk(chunk));
    input.on("end", () => {
      void dispose();
    });
    input.on("error", () => {
      void dispose();
    });
  }

  return {
    core,
    onChunk,
    handleLine,
    write: (obj) => writer.write(obj),
    flush: () => writer.flush(),
    dispose,
    bufferedLength: () => framer.bufferedLength(),
  };
}

/**
 * Start the sidecar and return its core (hosts may wrap / monkey-patch
 * `handleMethod` before the first request arrives).
 */
export function startSidecar(options: SidecarOptions = {}): HarborCore {
  return createSidecarSession(options).core;
}

/** CLI entry when run as `node out/harborSidecar.js` — see src/sidecarMain.ts. */
export function main(): void {
  startSidecar();
  process.stderr.write("[harbor-sidecar] ready\n");
}

/**
 * Node.js requirement of the bundled Pi runtime (`out/pi/pi.mjs`).
 *
 * The chunk bundles undici 8 (through `@earendil-works/pi-coding-agent`), whose
 * decompress interceptor binds `zlib.createZstdDecompress` at module init —
 * that API exists only since Node 22.15.0, and undici itself declares
 * `engines: node >= 22.19`. On an older Node the chunk dies at import with a
 * bare TypeError (`Cannot read properties of undefined (reading 'bind')` and
 * friends), so hosts must check the version before importing the chunk.
 *
 * Keep in sync with the JetBrains gate in
 * `jetbrains/src/main/kotlin/com/harbor/agents/HarborSidecarProcess.kt`
 * (`MIN_NODE`) and `NodeProvisioner.kt` (`NODE_VERSION`).
 */

/** Minimum Node line for importing the Pi chunk. */
export const PI_MIN_NODE = { major: 22, minor: 19 };

/** "22.13.1" / "v22.13.1" → { major: 22, minor: 13 }; unparsable → undefined. */
export function parseNodeVersion(
  version: string
): { major: number; minor: number } | undefined {
  const match = /^v?(\d+)\.(\d+)/.exec(version.trim());
  if (!match) {
    return undefined;
  }
  return { major: Number(match[1]), minor: Number(match[2]) };
}

/** True when `version` is at least `min` (default: the Pi requirement). */
export function nodeVersionAtLeast(
  version: string,
  min: { major: number; minor: number } = PI_MIN_NODE
): boolean {
  const parsed = parseNodeVersion(version);
  if (!parsed) {
    // Fail safe: an unparsable runtime reports its problem instead of crashing
    // the chunk import with a bare TypeError later.
    return false;
  }
  return (
    parsed.major > min.major ||
    (parsed.major === min.major && parsed.minor >= min.minor)
  );
}

/**
 * Human-readable reason when the running Node cannot import the Pi chunk,
 * `undefined` when it can. `version` defaults to the current runtime.
 */
export function piNodeVersionProblem(
  version: string = process.versions.node
): string | undefined {
  if (nodeVersionAtLeast(version)) {
    return undefined;
  }
  return (
    `найден Node ${version}, а Pi-ядро требует Node ≥ ` +
    `${PI_MIN_NODE.major}.${PI_MIN_NODE.minor} (в out/pi/pi.mjs используется ` +
    `zlib zstd из Node 22.15+)`
  );
}

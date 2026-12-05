/**
 * Harbor Skills discovery for the Figma host (Pi sidecar).
 * Scans ~/.harbor/skills, bundled out/figma-skills, and repo .harbor/skills.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export function resolveFigmaSkillDirectories(): string[] {
  const dirs: string[] = [];
  const global = path.join(os.homedir(), ".harbor", "skills");
  if (fs.existsSync(global)) {
    dirs.push(global);
  }
  const figmaHome = path.join(os.homedir(), ".harbor", "figma", "skills");
  if (fs.existsSync(figmaHome)) {
    dirs.push(figmaHome);
  }
  const bundled = path.join(__dirname, "figma-skills");
  if (fs.existsSync(bundled)) {
    dirs.push(bundled);
  }
  const repo = path.join(__dirname, "..", ".harbor", "skills");
  if (fs.existsSync(repo)) {
    dirs.push(repo);
  }
  return [...new Set(dirs)];
}


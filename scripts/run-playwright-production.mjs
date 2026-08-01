import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const nextDir = path.join(repoRoot, ".next");
if (path.basename(nextDir) !== ".next" || !fs.existsSync(path.join(repoRoot, "package.json"))) {
  throw new Error(`Refusing production cleanup outside repository root: ${nextDir}`);
}
fs.rmSync(nextDir, { recursive: true, force: true });

const env = {
  ...process.env,
  CI: "1",
  NEXT_PUBLIC_PLAYWRIGHT_FIXTURES: "1",
  PLAYWRIGHT_SERVER: "production",
  PLAYWRIGHT_PORT: process.env.PLAYWRIGHT_PORT ?? "3100",
};

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const build = spawnSync(npmCommand, ["run", "build"], {
  cwd: repoRoot,
  stdio: "inherit",
  env,
  shell: process.platform === "win32",
});
if (build.error) {
  console.error("Production build process failed to start:", build.error);
}
if (build.status !== 0) process.exit(build.status ?? 1);
if (!fs.existsSync(path.join(nextDir, "BUILD_ID"))) {
  throw new Error("Production build completed without .next/BUILD_ID");
}

const command = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(command, ["playwright", "test", ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: repoRoot,
  env,
  shell: process.platform === "win32",
});
if (result.error) {
  console.error("Playwright process failed to start:", result.error);
}
process.exit(result.status ?? 1);

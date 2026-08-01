import { spawnSync } from "node:child_process";

const command = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(command, ["playwright", "test"], {
  stdio: "inherit",
  env: { ...process.env, PLAYWRIGHT_SERVER: "production" },
});
process.exit(result.status ?? 1);

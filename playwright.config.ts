import { defineConfig, devices } from "@playwright/test";

const production = process.env.PLAYWRIGHT_SERVER === "production";
const port = process.env.PLAYWRIGHT_PORT ?? "3000";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  snapshotPathTemplate: "{testDir}/phase167VisualRegressionMatrix.spec.ts-snapshots/{arg}{ext}",
  use: {
    // Match Next's canonical dev origin so the HMR/client runtime is same-origin.
    // Using 127.0.0.1 causes Next 16 to block the dev HMR resource and leaves
    // the server-rendered shell unhydrated in browser tests.
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: production ? `npm run start -- -p ${port}` : `npm run dev -- -p ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

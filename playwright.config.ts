import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";

// Two throwaway servers, each with its own temporary data folder:
//   local  port 4779  the app you run yourself, offline
//   demo   port 4780  the public demo (LEDGER_MODE=demo), a production build
// Neither touches data/. Test workers inherit the made-up passphrase through the environment.
process.env.E2E_PASSPHRASE ??= `test-${randomBytes(9).toString("hex")}`;
const dir = (name: string) => path.join(os.tmpdir(), `ledger-e2e-${name}-${process.pid}`);

export default defineConfig({
  timeout: 90_000,
  expect: { timeout: 20_000 }, // first visit to each page compiles it in dev mode
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  projects: [
    { name: "local", testDir: "tests/e2e", testMatch: "app.spec.ts", use: { baseURL: "http://127.0.0.1:4779" } },
    { name: "demo", testDir: "tests/e2e", testMatch: "demo.spec.ts", use: { baseURL: "http://127.0.0.1:4780" } },
  ],
  use: { trace: "retain-on-failure" },
  webServer: [
    {
      command: "npx next dev --turbopack -H 127.0.0.1 -p 4779",
      env: { LEDGER_DATA_DIR: dir("local"), LEDGER_OFFLINE: "1", NEXT_DIST_DIR: ".next-e2e", NEXT_TELEMETRY_DISABLED: "1" },
      url: "http://127.0.0.1:4779/unlock",
      timeout: 120_000,
    },
    {
      command: "npx next build && npx next start -H 127.0.0.1 -p 4780",
      env: {
        LEDGER_MODE: "demo",
        LEDGER_PUBLIC_HOST: "127.0.0.1:4780",
        LEDGER_DATA_DIR: dir("demo"),
        LEDGER_DEMO_PER_IP_HOUR: "8",
        NEXT_DIST_DIR: ".next-demo",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      url: "http://127.0.0.1:4780/api/health",
      timeout: 240_000,
    },
  ],
});

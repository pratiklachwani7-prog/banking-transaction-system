import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
process.env.BANK_E2E_PASSWORD ||= `Fictional-${randomBytes(18).toString("hex")}`;
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    channel: "msedge",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node ../Backend/test/helpers/e2e-server.js",
    url: "http://127.0.0.1:4173/__e2e/ready",
    reuseExistingServer: false,
    timeout: 90000,
  },
});

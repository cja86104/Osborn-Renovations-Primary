import { defineConfig, devices } from "@playwright/test";
import { loadEnv } from "vite";

// Browser tests use the Osborn Testing settings from .env / .env.local (TEST_ values), like npm run dev.
for (const [key, value] of Object.entries(loadEnv("test", process.cwd(), "TEST_"))) {
  process.env[key] ??= value;
}

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:5173";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  // The screenshot run for comparing screens with the locked mockups runs only on request: --grep @signoff.
  ...(process.argv.some((arg) => arg.includes("@signoff")) ? {} : { grepInvert: /@signoff/ }),
  projects: [
    { name: "iphone-webkit", use: { ...devices["iPhone 15"] } },
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  ...(process.env.E2E_BASE_URL === undefined
    ? { webServer: { command: "npm run dev", url: `${baseURL}/auth/sign-in`, reuseExistingServer: true, timeout: 120_000 } }
    : {}),
});

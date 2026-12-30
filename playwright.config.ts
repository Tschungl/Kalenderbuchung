import { defineConfig, devices } from "@playwright/test";

/**
 * Browser-Tests gegen die gebaute App: erst `npm run build`, dann `npm run test:e2e`.
 * Google, Microsoft, der KI-Assistent und der Mailserver sind simuliert (e2e/support/mocks.cjs), die Datenbank ist echt.
 */
const PORT = 3100;
export const MOCK_PORT = 3102;
export const CRON_SECRET = "nur-fuer-tests-nur-fuer-tests";
process.env.DATABASE_URL ??= "postgresql://kalender:kalender@localhost:5432/kalender";
process.env.AUTH_SECRET ??= "nur-fuer-tests-nur-fuer-tests-nur-fuer-tests";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 3 : 4,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    actionTimeout: 8_000,
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 850 } } },
    // Die Sicherheitstests fragen nur den Server, ein zweites Gerät ändert daran nichts
    { name: "handy", use: { ...devices["Pixel 7"] }, testIgnore: "sicherheit.spec.ts" },
  ],
  webServer: {
    command: [
      "cp -r .next/static .next/standalone/.next/",
      "cp -r public .next/standalone/",
      "node --require ./e2e/support/mocks.cjs .next/standalone/server.js",
    ].join(" && "),
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    env: {
      NODE_ENV: "production",
      PORT: String(PORT),
      // Nicht 127.0.0.1: Next.js hielte die Umschreibung für eigene Domains sonst für eine fremde Adresse
      HOSTNAME: "localhost",
      APP_URL: `http://localhost:${PORT}`,
      AUTH_URL: `http://localhost:${PORT}`,
      AUTH_GOOGLE_ID: "google-test",
      AUTH_GOOGLE_SECRET: "x",
      AUTH_MICROSOFT_ENTRA_ID_ID: "microsoft-test",
      AUTH_MICROSOFT_ENTRA_ID_SECRET: "x",
      AUTH_MICROSOFT_ENTRA_ID_ISSUER: "https://login.microsoftonline.com/common/v2.0",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: "3101",
      MOCK_PORT: String(MOCK_PORT),
      DEMO_CALENDAR: "",
      ANTHROPIC_API_KEY: "test",
      // Die Hintergrundarbeit stoßen die Tests selbst an
      DISABLE_REMINDER_LOOP: "1",
      CRON_SECRET,
      ENCRYPTION_KEY: "",
      SIGNUP_ALLOWED: "example.com",
      // Eine Adresse für jeden gleichzeitig laufenden Test (siehe `operate` in e2e/support/world.ts)
      OPERATOR_EMAILS: Array.from({ length: 8 }, (_, i) => `betreiber-${i}@example.com`).join(),
    },
  },
});

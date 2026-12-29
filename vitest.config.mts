import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"], // e2e/ läuft mit Playwright
    // Unabhängig von der lokalen .env, damit Tests überall gleich laufen
    env: { AUTH_SECRET: "nur-fuer-tests-nur-fuer-tests-nur-fuer-tests", ENCRYPTION_KEY: "", DEMO_CALENDAR: "", SMTP_HOST: "" },
  },
});

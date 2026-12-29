import type { NextConfig } from "next";

// Die Sicherheits-Kopfzeilen der Seiten setzt src/proxy.ts, weil sie bei jedem Aufruf neu berechnet werden.
const nextConfig: NextConfig = {
  output: "standalone", // schlankes Docker-Image
  poweredByHeader: false,
  // Besuchte Dashboard-Seiten kurz im Browser behalten; Änderungen im Dashboard leeren diesen Speicher sofort
  experimental: { staleTimes: { dynamic: 20, static: 30 } },
  async headers() {
    return [
      // Das Einbettungsskript darf von jeder Webseite geladen werden
      { source: "/embed.js", headers: [{ key: "Cache-Control", value: "public, max-age=3600" }] },
      { source: "/_next/static/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }] },
    ];
  },
};

export default nextConfig;

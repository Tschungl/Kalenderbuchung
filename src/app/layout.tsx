import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

/** Hauptschrift, wird vorab geladen. Seltene Zeichen kommen aus dem Paket in globals.css. */
const hanken = localFont({
  src: "../../node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-hanken",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Kalenderbuchung", template: "%s · Kalenderbuchung" },
  description: "Termine buchen, direkt aus dem eigenen Kalender (Google oder Outlook)",
};

// Jeder Aufruf bekommt eine eigene Skript-Kennung (siehe src/proxy.ts), deshalb keine vorab gebauten Seiten
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#f2f5f3" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" className={hanken.variable}>
      <body className="min-h-screen bg-ground text-ink antialiased">{children}</body>
    </html>
  );
}

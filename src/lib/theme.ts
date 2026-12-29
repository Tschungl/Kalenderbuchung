import type { Viewport } from "next";

/** Farbe der Browserleiste auf Seiten der App, passend zu „app“ in globals.css */
export const APP_VIEWPORT: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f5f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1513" },
  ],
};

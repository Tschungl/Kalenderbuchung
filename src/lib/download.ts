import { take } from "@/lib/security/rateLimit";

/** Begrenzt Downloads mit Kundendaten pro Person. Liefert die Absage oder null. */
export function downloadBlocked(userId: string): Response | null {
  const allowed = take("export", userId);
  if (allowed.ok) return null;
  return new Response("Das waren viele Downloads kurz hintereinander. Bitte warte ein paar Minuten.", {
    status: 429,
    headers: { "Retry-After": String(allowed.retryAfter), "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** Datei zum Herunterladen, die nirgends zwischengespeichert wird */
export function fileResponse(body: BodyInit, { name, type }: { name: string; type: string }) {
  return new Response(body, {
    headers: {
      "Content-Type": `${type}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

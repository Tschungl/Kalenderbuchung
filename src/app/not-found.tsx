import type { Metadata } from "next";

export const metadata: Metadata = { title: "Seite nicht gefunden" };

export default function NotFound() {
  return (
    <main className="app mx-auto max-w-lg px-6 py-24">
      <h1 className="text-3xl font-bold tracking-tight">Diese Seite gibt es nicht</h1>
      <p className="mt-4 text-soft">
        Vielleicht wurde der Meeting-Typ umbenannt oder der Link ist unvollständig. Bitte den Link prüfen oder beim Absender einen neuen anfragen.
      </p>
    </main>
  );
}

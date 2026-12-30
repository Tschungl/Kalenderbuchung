import Link from "next/link";

export const metadata = { title: "Nicht gefunden" };

export default function DashboardNotFound() {
  return (
    <div className="card max-w-lg space-y-4">
      <h1 className="text-xl font-bold">Hier ist nichts zu finden</h1>
      <p className="text-soft">Vielleicht wurde das Gesuchte gelöscht, oder es gehört zu einer anderen Organisation.</p>
      <Link href="/dashboard" className="btn">Zur Übersicht</Link>
    </div>
  );
}

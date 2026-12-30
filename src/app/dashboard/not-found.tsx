import Link from "next/link";
import { getT, pageTitle } from "@/lib/teamLanguage";

export const generateMetadata = pageTitle("Nicht gefunden", "Not found");

export default async function DashboardNotFound() {
  const t = await getT();
  return (
    <div className="card max-w-lg space-y-4">
      <h1 className="text-xl font-bold">{t("Hier ist nichts zu finden", "There is nothing here")}</h1>
      <p className="text-soft">{t("Vielleicht wurde das Gesuchte gelöscht, oder es gehört zu einer anderen Organisation.", "Perhaps it has been deleted, or it belongs to another organisation.")}</p>
      <Link href="/dashboard" className="btn">{t("Zur Übersicht", "Go to overview")}</Link>
    </div>
  );
}

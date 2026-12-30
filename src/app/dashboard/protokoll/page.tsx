import { ActivityDays } from "@/components/dashboard/ActivityList";
import { AutoSelect } from "@/components/ui/AutoSelect";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { AREAS, readActivity } from "@/lib/activity";
import { MAX_ROWS, PAGE, readLimit } from "@/lib/bookingFilter";
import { loadMembers } from "@/lib/members";
import { storable } from "@/lib/security/input";
import { requireManagerPage } from "@/lib/session";

export const metadata = { title: "Protokoll" };

type Search = { bereich?: string; wer?: string; anzahl?: string };

/** Wer in der Organisation was geändert hat. Nur für Inhaber und Admins. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { org, user } = await requireManagerPage();
  const params = await searchParams;
  const area = Object.keys(AREAS).find((key) => key === params.bereich) ?? "";
  const who = storable(String(params.wer ?? ""));
  const limit = readLimit(params.anzahl);
  const [found, members] = await Promise.all([
    readActivity({ organizationId: org.id, ...(area && { area }), ...(who && { userId: who }) }, limit + 1, user.timeZone),
    loadMembers(org.id),
  ]);
  const more = new URLSearchParams({ ...(area && { bereich: area }), ...(who && { wer: who }), anzahl: String(limit + PAGE) });
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <WarmLink href="/dashboard/settings#protokoll" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          Einstellungen
        </WarmLink>
        <h1 className="page-title mt-3">Protokoll</h1>
        <p className="mt-1 text-soft">Was im Team geändert wurde, ein Jahr lang. Namen von Kunden stehen nicht darin.</p>
      </div>
      <form action="/dashboard/protokoll" className="flex flex-wrap gap-2">
        <AutoSelect name="bereich" defaultValue={area} aria-label="Bereich" className="min-w-40 flex-1 sm:flex-none">
          <option value="">Alle Bereiche</option>
          {Object.entries(AREAS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </AutoSelect>
        <AutoSelect name="wer" defaultValue={who} aria-label="Person" className="min-w-40 flex-1 sm:flex-none">
          <option value="">Alle Personen</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </AutoSelect>
      </form>
      <ActivityDays entries={found.slice(0, limit)} timeZone={user.timeZone} />
      {!found.length && <p className="card text-soft">{area || who ? "Dazu gibt es keine Einträge." : "Noch keine Einträge. Hier steht, sobald jemand etwas ändert."}</p>}
      {found.length > limit && limit < MAX_ROWS && (
        <div className="text-center">
          <WarmLink href={`/dashboard/protokoll?${more}`} scroll={false} className="btn-secondary">Weitere anzeigen</WarmLink>
        </div>
      )}
    </div>
  );
}

import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { SearchField } from "@/components/ui/SearchField";
import { WarmLink } from "@/components/ui/WarmLink";
import { MAX_ROWS, PAGE, readLimit, readSearch } from "@/lib/bookingFilter";
import { listCustomers } from "@/lib/customers";
import { dateFormat } from "@/lib/format";
import { accessOf, requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";

export const generateMetadata = pageTitle("Kunden", "Customers");

type Search = { suche?: string; anzahl?: string; geloescht?: string };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getT();
  const ctx = await requireMember();
  const params = await searchParams;
  const query = readSearch(params.suche);
  const limit = readLimit(params.anzahl);
  const found = await listCustomers(accessOf(ctx), query, limit + 1);
  const customers = found.slice(0, limit);
  const day = (date: Date) => dateFormat(t.locale, { day: "numeric", month: "short", year: "numeric", timeZone: ctx.user.timeZone }).format(date);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t("Kunden", "Customers")}</h1>
        <form action="/dashboard/kunden" className="min-w-56 max-sm:flex-1">
          <SearchField defaultValue={query} />
        </form>
      </div>

      {params.geloescht && (
        <p role="status" className="step-in flex items-center gap-2 rounded-xl bg-good-wash p-4 text-sm font-medium text-good">
          <Icon name="check" />
          {t("Die Daten sind gelöscht.", "The data has been deleted.")}
        </p>
      )}

      {customers.length > 0 ? (
        <ul className="card divide-y divide-line overflow-clip p-0">
          {customers.map((c) => (
            <li key={c.id}>
              <WarmLink href={`/dashboard/kunden/${c.id}`} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-raised focus-visible:-outline-offset-2">
                <Avatar name={c.name} className="h-10 w-10 text-sm max-sm:hidden" />
                <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                  <span className="block min-w-0 flex-1">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{c.name}</span>
                    {c.name !== c.email && <span className="block text-sm text-muted [overflow-wrap:anywhere]">{[c.company, c.email ?? c.phone ?? t("ohne E-Mail-Adresse", "no email address")].filter(Boolean).join(" · ")}</span>}
                  </span>
                  <span className="block text-sm text-soft sm:text-right">
                    {c.next ? <span className="font-medium text-accent-text">{t("Nächster Termin ", "Next appointment ")}{day(c.next)}</span> : c.last ? t(`Zuletzt ${day(c.last)}`, `Last seen ${day(c.last)}`) : t("Kein Termin", "No appointment")}
                    <span className="block text-muted max-sm:hidden">{c.bookings === 1 ? t("1 Termin", "1 appointment") : t(`${c.bookings} Termine`, `${c.bookings} appointments`)}</span>
                  </span>
                </span>
              </WarmLink>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card text-soft">{query ? t("Dazu wurde niemand gefunden.", "No one was found.") : t("Hier stehen alle, die einen Termin gebucht haben.", "Everyone who has booked an appointment appears here.")}</p>
      )}
      {found.length > limit && limit < MAX_ROWS && (
        <div className="text-center">
          <WarmLink href={`/dashboard/kunden?${new URLSearchParams({ ...(query && { suche: query }), anzahl: String(limit + PAGE) })}`} scroll={false} className="btn-secondary">
            {t("Weitere anzeigen", "Show more")}
          </WarmLink>
        </div>
      )}
    </div>
  );
}

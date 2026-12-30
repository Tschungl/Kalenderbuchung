import { notFound } from "next/navigation";
import { BookingDays } from "@/components/dashboard/BookingRow";
import { SeriesCard } from "@/components/dashboard/SeriesCard";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { nowMs } from "@/lib/clock";
import { findCustomer } from "@/lib/customers";
import { phoneLink } from "@/lib/phone";
import { accessOf, canManage, mayEdit, requireMember } from "@/lib/session";
import { deleteCustomerData } from "../actions";

export const metadata = { title: "Kunde" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMember();
  const { user, membership, loneHost } = ctx;
  const customer = await findCustomer(accessOf(ctx), (await params).id);
  if (!customer) notFound();
  const manager = canManage(membership.role);
  const now = nowMs();
  const upcoming = customer.bookings.filter((b) => b.endTime.getTime() >= now).reverse();
  const past = customer.bookings.filter((b) => b.endTime.getTime() < now);
  const missed = past.filter((b) => b.status === "CONFIRMED" && b.noShowAt).length;
  const ahead = upcoming.filter((b) => b.seriesId && b.status === "CONFIRMED" && b.startTime.getTime() > now);
  const series = [...new Set(ahead.map((b) => b.seriesId))].map((id) => ahead.filter((b) => b.seriesId === id)).filter((s) => s.length > 1);
  // Was schon in einer Serie steht, muss darunter nicht noch einmal stehen
  const single = upcoming.filter((b) => !series.some((s) => s.includes(b)));
  const onlyHost = manager ? undefined : user.id;
  return (
    <div className="space-y-8">
      <div>
        <WarmLink href="/dashboard/kunden" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          Alle Kunden
        </WarmLink>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="page-title [overflow-wrap:anywhere]">{customer.name}</h1>
            <p className="mt-1 flex flex-wrap gap-x-4 [overflow-wrap:anywhere]">
              {customer.company && <span>{customer.company}</span>}
              {customer.email && <a href={`mailto:${customer.email}`} className="link">{customer.email}</a>}
              {customer.phone && <a href={phoneLink(customer.phone)} className="link">{customer.phone}</a>}
              {!customer.email && !customer.phone && <span className="text-muted">Keine E-Mail-Adresse oder Telefonnummer gespeichert</span>}
            </p>
            {missed > 0 && <p className="mt-1 text-sm text-bad">{missed === 1 ? "Einmal" : `${missed}-mal`} nicht erschienen</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <WarmLink href={`/dashboard/bookings/neu?kunde=${customer.id}`} className="btn btn-sm">
              <Icon name="plus" className="h-4 w-4" />
              Termin eintragen
            </WarmLink>
            {manager && (
              <a href={`/dashboard/kunden/${customer.id}/auskunft`} download className="btn-secondary btn-sm" title="Alles, was über diese Person gespeichert ist, als Text zum Weiterschicken">
                <Icon name="download" className="h-4 w-4" />
                Auskunft laden
              </a>
            )}
            {manager && (
              <ConfirmButton
                action={deleteCustomerData.bind(null, customer.id)}
                label="Daten löschen"
                icon="trash"
                className="btn-secondary btn-sm"
                title="Alle Daten dieser Person löschen?"
                text="Name, Firma, E-Mail-Adresse, Telefonnummer, Nachrichten und Antworten verschwinden aus allen Terminen und Gesprächen. Das lässt sich nicht rückgängig machen. Einträge in euren Kalendern und schon verschickte Mails bleiben bestehen, die Statistik auch."
                confirmLabel="Endgültig löschen"
              />
            )}
          </div>
        </div>
      </div>

      {series.map((bookings) => {
        const [{ seriesId, eventType: { title } }] = bookings;
        return (
          <SeriesCard
            key={seriesId}
            bookings={bookings}
            title={`Serie: ${title}, noch ${bookings.length} Termine`}
            label={`${title} mit ${customer.name}`}
            timeZone={user.timeZone}
            editable={bookings.every((b) => mayEdit(b, user.id, membership.role))}
          />
        );
      })}
      {single.length > 0 && (
        <section className="space-y-4">
          <h2 className="section-title">{series.length ? "Weitere kommende Termine" : "Kommende Termine"}</h2>
          <BookingDays bookings={single} timeZone={user.timeZone} onlyHost={onlyHost} loneHost={loneHost} oneCustomer />
        </section>
      )}
      {past.length > 0 && (
        <section className="space-y-4">
          <h2 className="section-title">Vergangene Termine</h2>
          <BookingDays bookings={past} timeZone={user.timeZone} onlyHost={onlyHost} oneCustomer />
          {customer.more && <p className="text-sm text-muted">Hier stehen die letzten {customer.bookings.length} Termine. Ältere findest du unter Buchungen.</p>}
        </section>
      )}
    </div>
  );
}

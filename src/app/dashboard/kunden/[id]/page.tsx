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
import { getT, pageTitle } from "@/lib/teamLanguage";
import { deleteCustomerData } from "../actions";

export const generateMetadata = pageTitle("Kunde", "Customer");

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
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
          {t("Alle Kunden", "All customers")}
        </WarmLink>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="page-title [overflow-wrap:anywhere]">{customer.name}</h1>
            <p className="mt-1 flex flex-wrap gap-x-4 [overflow-wrap:anywhere]">
              {customer.company && <span>{customer.company}</span>}
              {customer.email && <a href={`mailto:${customer.email}`} className="link">{customer.email}</a>}
              {customer.phone && <a href={phoneLink(customer.phone)} className="link">{customer.phone}</a>}
              {!customer.email && !customer.phone && <span className="text-muted">{t("Keine E-Mail-Adresse oder Telefonnummer gespeichert", "No email address or phone number saved")}</span>}
            </p>
            {missed > 0 && <p className="mt-1 text-sm text-bad">{missed === 1 ? t("Einmal nicht erschienen", "Missed one appointment") : t(`${missed}-mal nicht erschienen`, `Missed ${missed} appointments`)}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <WarmLink href={`/dashboard/bookings/neu?kunde=${customer.id}`} className="btn btn-sm">
              <Icon name="plus" className="h-4 w-4" />
              {t("Termin eintragen", "Add appointment")}
            </WarmLink>
            {manager && (
              <a href={`/dashboard/kunden/${customer.id}/auskunft`} download className="btn-secondary btn-sm" title={t("Alles, was über diese Person gespeichert ist, als Text zum Weiterschicken", "Everything stored about this person, as text you can pass on")}>
                <Icon name="download" className="h-4 w-4" />
                {t("Auskunft laden", "Download data report")}
              </a>
            )}
            {manager && (
              <ConfirmButton
                action={deleteCustomerData.bind(null, customer.id)}
                label={t("Daten löschen", "Delete data")}
                icon="trash"
                className="btn-secondary btn-sm"
                title={t("Alle Daten dieser Person löschen?", "Delete all data of this person?")}
                text={t("Name, Firma, E-Mail-Adresse, Telefonnummer, Nachrichten und Antworten verschwinden aus allen Terminen und Gesprächen. Das lässt sich nicht rückgängig machen. Einträge in euren Kalendern und schon verschickte Mails bleiben bestehen, die Statistik auch.", "Name, company, email address, phone number, messages and answers will disappear from all appointments and conversations. This can’t be undone. Entries in your calendars and emails already sent will remain, as will the statistics.")}
                confirmLabel={t("Endgültig löschen", "Delete permanently")}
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
            title={t(`Serie: ${title}, noch ${bookings.length} Termine`, `Series: ${title}, ${bookings.length} appointments left`)}
            label={t(`${title} mit ${customer.name}`, `${title} with ${customer.name}`)}
            timeZone={user.timeZone}
            editable={bookings.every((b) => mayEdit(b, user.id, membership.role))}
          />
        );
      })}
      {single.length > 0 && (
        <section className="space-y-4">
          <h2 className="section-title">{series.length ? t("Weitere kommende Termine", "More upcoming appointments") : t("Kommende Termine", "Upcoming appointments")}</h2>
          <BookingDays bookings={single} timeZone={user.timeZone} onlyHost={onlyHost} loneHost={loneHost} oneCustomer />
        </section>
      )}
      {past.length > 0 && (
        <section className="space-y-4">
          <h2 className="section-title">{t("Vergangene Termine", "Past appointments")}</h2>
          <BookingDays bookings={past} timeZone={user.timeZone} onlyHost={onlyHost} oneCustomer />
          {customer.more && <p className="text-sm text-muted">{t("Hier stehen die letzten ", "These are the last ")}{customer.bookings.length}{t(" Termine. Ältere findest du unter Buchungen.", " appointments. You can find older ones under Bookings.")}</p>}
        </section>
      )}
    </div>
  );
}

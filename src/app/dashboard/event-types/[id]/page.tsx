import Link from "next/link";
import { notFound } from "next/navigation";
import { EventTypeMenu } from "@/components/dashboard/EventTypeMenu";
import { EventTypeForm } from "@/components/eventType/EventTypeForm";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { bookingPageUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { loadMembers } from "@/lib/members";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { parseIntake } from "@/lib/intake";
import { parseRules } from "@/lib/negotiation/rules";
import { requireManagerPage } from "@/lib/session";
import { updateEventType } from "../../actions";

export const metadata = { title: "Meeting-Typ bearbeiten" };

export default async function EditEventTypePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { org } = await requireManagerPage();
  const [found, members] = await Promise.all([
    db.eventType.findFirst({
      where: { id, organizationId: org.id, archivedAt: null },
      include: { hosts: { orderBy: { id: "asc" }, select: { userId: true, required: true, weight: true } } },
    }),
    loadMembers(org.id),
  ]);
  if (!found) notFound();
  const { title, slug, active, negotiation, intake, hosts, description, durationMin, bufferBeforeMin, bufferAfterMin } = found;
  const { minNoticeMin, maxDaysAhead, slotStepMin, mode, locationType, locationValue, maxGuests, listed, maxPerDay, maxPerWeek, changeNoticeMin, requiresConfirmation, language } = found;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title min-w-0 [overflow-wrap:anywhere]">{title}</h1>
        <div className="flex items-center gap-2">
          {active && (
            <>
              <CopyButton value={bookingPageUrl(org, slug)} label="Link kopieren" className="btn-secondary" />
              <Link href={`/${org.slug}/${slug}`} target="_blank" className="btn-secondary">
                Ansehen
                <Icon name="external" className="h-4 w-4" />
              </Link>
            </>
          )}
          <EventTypeMenu id={id} title={title} active={active} />
        </div>
      </div>
      <EventTypeForm
        action={updateEventType.bind(null, id)}
        values={{
          title, slug, description, durationMin, bufferBeforeMin, bufferAfterMin, minNoticeMin, maxDaysAhead, slotStepMin,
          mode, locationType, locationValue, maxGuests, active, listed, maxPerDay, maxPerWeek, changeNoticeMin, requiresConfirmation, language, hosts,
          intake: parseIntake(intake),
          negotiation: parseRules(negotiation),
        }}
        members={members}
        linkPrefix={`${bookingPageUrl(org).replace(/^https?:\/\//, "")}/`}
        usualLanguage={org.language}
        assistantReady={negotiationAvailable()}
      />
    </div>
  );
}

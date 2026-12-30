import { notFound } from "next/navigation";
import { EventTypeMenu } from "@/components/dashboard/EventTypeMenu";
import { EventTypeForm } from "@/components/eventType/EventTypeForm";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { bookingPageUrl } from "@/lib/appUrl";
import { readHours } from "@/lib/bookable";
import { db } from "@/lib/db";
import { readFollowUp } from "@/lib/followUp";
import { loadMembers } from "@/lib/members";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { parseIntake } from "@/lib/intake";
import { parseRules } from "@/lib/negotiation/rules";
import { requireManagerPage } from "@/lib/session";
import { loadEventTypeForTeam } from "@/lib/slots";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { readTranslation } from "@/lib/translation";
import { hostOptions, hostParam } from "@/lib/wish";
import { updateEventType } from "../../actions";

export const generateMetadata = pageTitle("Meeting-Typ bearbeiten", "Edit meeting type");

export default async function EditEventTypePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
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
  const { title, slug, active } = found;
  const type = found.hostChoice ? await loadEventTypeForTeam(org.id, slug) : null;
  const options = type ? hostOptions(type) : [];
  const url = bookingPageUrl(org, slug);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title min-w-0 [overflow-wrap:anywhere]">{title}</h1>
        <div className="flex items-center gap-2">
          {active && (
            <>
              <CopyButton value={url} label={t("Link kopieren", "Copy link")} className="btn-secondary" />
              <a href={`/${org.slug}/${slug}`} target="_blank" className="btn-secondary">
                {t("Ansehen", "View")}
                <Icon name="external" className="h-4 w-4" />
              </a>
            </>
          )}
          <EventTypeMenu id={id} title={title} active={active} />
        </div>
      </div>
      <EventTypeForm
        action={updateEventType.bind(null, id)}
        values={{ ...found, hours: readHours(found.hours), intake: parseIntake(found.intake), negotiation: parseRules(found.negotiation), followUp: readFollowUp(found.followUp), translation: readTranslation(found.translation) }}
        members={members}
        personalLinks={options.map((host) => ({ name: host.name, url: `${url}?${new URLSearchParams({ host: hostParam(options, host) })}` }))}
        linkPrefix={`${bookingPageUrl(org).replace(/^https?:\/\//, "")}/`}
        orgName={org.name}
        usualLanguage={org.language}
        assistantReady={negotiationAvailable()}
      />
    </div>
  );
}

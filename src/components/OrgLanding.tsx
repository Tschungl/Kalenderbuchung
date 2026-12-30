import { after } from "next/server";
import { BrandedPage } from "@/components/BrandedPage";
import { OrgMark } from "@/components/OrgMark";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { durationRange } from "@/lib/bookable";
import type { Branding } from "@/lib/branding";
import { isGroup } from "@/lib/seats";
import { warmUpOrganization } from "@/lib/slots";
import { pageTexts } from "@/lib/texts/page";
import { inLanguage } from "@/lib/translation";
import type { Visitor } from "@/lib/visitor";

type Org = Branding & {
  id: string;
  name: string;
  slug: string;
  imprintUrl: string | null;
  privacyUrl: string | null;
  customDomain: string | null;
  domainVerifiedAt: Date | null;
  eventTypes: { id: string; slug: string; title: string; durationMin: number; moreDurations: number[]; description: string | null; translation: unknown; seats: number; showSeats: boolean }[];
};

/** Startseite einer Organisation mit allen buchbaren Meeting-Typen. basePath "" bei eigener Domain. */
export function OrgLanding({ org, basePath, visitor: { voice, otherLanguage, query, deadLink } }: { org: Org; basePath: string; visitor: Visitor }) {
  const tx = pageTexts(voice);
  // Kalender schon abfragen, während der Besucher noch auswählt
  after(() => warmUpOrganization(org.id).catch((err) => console.error("[slots] Vorwärmen fehlgeschlagen", err)));
  return (
    <BrandedPage org={org} voice={voice} otherLanguage={otherLanguage}>
      <div className="mx-auto max-w-2xl px-2 py-4 sm:py-8">
        <OrgMark name={org.name} logoUrl={org.logoUrl} />
        <h1 className="mt-10 text-4xl font-bold tracking-tight sm:text-5xl">{org.welcomeTitle || tx.bookWith(org.name)}</h1>
        {org.welcomeText && <p className="mt-4 max-w-prose whitespace-pre-line text-lg text-soft">{org.welcomeText}</p>}
        {deadLink && (
          <p role="status" className="mt-8 rounded-xl bg-warn-wash px-4 py-3 text-warn">
            {tx.noEventHere} {org.eventTypes.length > 0 && tx.perhapsOneOfThese}
          </p>
        )}
        <ul className="mt-10 space-y-3">
          {org.eventTypes.map((type) => inLanguage(type, voice)).map((et) => (
            <li key={et.id}>
              <WarmLink
                href={`${basePath}/${et.slug}${query}`}
                className="group flex items-stretch overflow-hidden rounded-2xl bg-surface shadow-[0_1px_2px_rgb(10_30_22/0.08)] transition-shadow hover:shadow-[0_10px_28px_-12px_rgb(10_30_22/0.35)]"
              >
                <span className="grid w-20 shrink-0 place-content-center bg-accent py-3 text-center text-on-accent sm:w-24">
                  <span className={`font-bold leading-none tabular-nums ${et.moreDurations.length ? "text-lg" : "text-2xl"}`}>{durationRange(et)}</span>
                  <span className="mt-1 text-xs font-medium">{tx.min}</span>
                </span>
                <span className="min-w-0 flex-1 px-5 py-4">
                  <span className="block text-lg font-bold">{et.title}</span>
                  {isGroup(et) && (
                    <span className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-soft">
                      <Icon name="people" className="h-4 w-4" />
                      {tx.groupOf(et.showSeats ? et.seats : null)}
                    </span>
                  )}
                  {et.description && <span className="mt-1 line-clamp-2 block text-sm text-soft">{et.description}</span>}
                </span>
                <span className="grid place-content-center pr-4 text-muted transition-transform group-hover:translate-x-0.5">
                  <Icon name="right" />
                </span>
              </WarmLink>
            </li>
          ))}
        </ul>
        {org.eventTypes.length === 0 && <p className="mt-8 text-muted">{tx.nothingBookable}</p>}
      </div>
    </BrandedPage>
  );
}

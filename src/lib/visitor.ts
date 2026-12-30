import type { Language } from "@prisma/client";
import { headers } from "next/headers";
import { chooseLanguage, langOf, readLanguage, voiceOf, type Voice } from "@/lib/texts/voice";

/** Was Next.js einer Seite übergibt */
export type PageProps<Params> = { params: Promise<Params>; searchParams: Promise<Record<string, string | string[] | undefined>> };

type Org = { language: Language | null; salutation: string };

/** Steht in der Adresse der Übersicht, wenn der Besucher einem Link ohne Meeting-Typ gefolgt ist (siehe leadToOverview) */
export const DEAD_LINK = "weg";

export type Visitor = {
  voice: Voice;
  /**
   * Dieselbe Seite in der anderen Sprache. Umstellen lässt sie sich nur, wenn sie sich nach dem Browser richtet.
   */
  otherLanguage?: string;
  /** Hängt an Links zu weiteren Seiten, damit dort alles aus der Adresse erhalten bleibt, auch die selbst gewählte Sprache */
  query: string;
  /** Zu dem Link, über den der Besucher kam, gibt es keinen Meeting-Typ */
  deadLink: boolean;
};

/** Wie eine öffentliche Buchungsseite mit diesem Besucher spricht */
export async function visitorOf(org: Org, searchParams: PageProps<unknown>["searchParams"], eventType?: { language: Language | null }): Promise<Visitor> {
  const params = await searchParams;
  const lang = [params.lang].flat()[0];
  const voice = voiceOf(chooseLanguage({ lang, eventType, org, accept: (await headers()).get("accept-language") }), org.salutation);
  // Was sonst in der Adresse steht, bleibt, z.B. Name und E-Mail aus einem CRM
  const kept = Object.entries(params).flatMap(([key, value]) => (key === "lang" || key === DEAD_LINK || !value?.length ? [] : [[key, [value].flat()[0]]]));
  const withLanguage = (language?: string) => {
    const all = language ? [...kept, ["lang", language]] : kept;
    return all.length ? `?${new URLSearchParams(all)}` : "";
  };
  return {
    voice,
    otherLanguage: eventType?.language || org.language ? undefined : withLanguage(voice === "EN" ? "de" : "en"),
    query: withLanguage(readLanguage(lang) ? langOf(voice) : undefined),
    deadLink: !!params[DEAD_LINK],
  };
}

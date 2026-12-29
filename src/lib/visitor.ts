import type { Language } from "@prisma/client";
import { headers } from "next/headers";
import { chooseLanguage, langOf, readLanguage, voiceOf, type Voice } from "@/lib/texts/voice";

/** Was Next.js einer Seite übergibt */
export type PageProps<Params> = { params: Promise<Params>; searchParams: Promise<Record<string, string | string[] | undefined>> };

type Org = { language: Language | null; salutation: string };

export type Visitor = {
  voice: Voice;
  /** Die Sprache richtet sich nach dem Browser. Wer eine andere möchte, kann sie umstellen. */
  canSwitch: boolean;
  /** Hängt an Links zu weiteren Seiten, damit eine selbst gewählte Sprache dort bleibt */
  query: string;
};

/** Wie eine öffentliche Buchungsseite mit diesem Besucher spricht */
export async function visitorOf(org: Org, searchParams: PageProps<unknown>["searchParams"], eventType?: { language: Language | null }): Promise<Visitor> {
  const lang = [(await searchParams).lang].flat()[0];
  const voice = voiceOf(chooseLanguage({ lang, eventType, org, accept: (await headers()).get("accept-language") }), org.salutation);
  return {
    voice,
    canSwitch: !eventType?.language && !org.language,
    query: readLanguage(lang) ? `?lang=${langOf(voice)}` : "",
  };
}

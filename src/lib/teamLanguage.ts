import type { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import type { Language } from "@prisma/client";
import { auth } from "@/auth";
import { teamTexts, type T } from "@/lib/texts/team";
import { browserLanguage, readLanguage } from "@/lib/texts/voice";

/** Die Anmeldung, pro Anfrage nur einmal gelesen */
export const signedIn = cache(auth);

const fromVisitor = cache(async (): Promise<Language> => (await signedIn())?.user?.language ?? browserLanguage((await headers()).get("accept-language")));

/**
 * Texte in der Sprache der Person, die gerade liest. Angemeldet gilt, was unter „Mein Konto“ gewählt ist, sonst entscheidet
 * der Browser. `lang` ist die Angabe aus der Adresse, z.B. `?lang=en`, und geht vor.
 */
export const getT = async (lang?: unknown): Promise<T> => teamTexts(readLanguage(lang) ?? (await fromVisitor()));

/** Titel einer Seite für `generateMetadata` */
export const pageTitle = (de: string, en: string) => async () => ({ title: (await getT())(de, en) });
/** Dasselbe für Seiten vor der Anmeldung, die auf `?lang` hören */
export const openPageTitle =
  (de: string, en: string, more: Metadata = {}) =>
  async ({ searchParams }: { searchParams: Promise<{ lang?: string }> }) => ({ title: (await getT((await searchParams).lang))(de, en), ...more });


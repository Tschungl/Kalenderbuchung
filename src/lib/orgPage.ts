import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { knownAs, meantSlug } from "@/lib/addresses";
import { db } from "@/lib/db";
import { pageTexts } from "@/lib/texts/page";
import type { Voice } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";
import { DEAD_LINK, type PageProps } from "@/lib/visitor";

/** Meeting-Typen für die Übersicht. Einer mit festem Zeitraum steht dort, bis der letzte Tag überall auf der Welt vorbei ist. */
function withListed() {
  const today = new Date(Date.now() - 12 * 3_600_000).toISOString().slice(0, 10);
  const open = { OR: [{ bookableUntil: null }, { bookableUntil: { gte: today } }] };
  return { eventTypes: { where: { active: true, listed: true, ...open }, orderBy: { createdAt: "asc" } } } satisfies Prisma.OrganizationInclude;
}

/**
 * Organisation mit allem, was auf ihrer Übersicht steht, auch unter einer früheren Adresse. Ihre heutige steht im Ergebnis.
 * Pro Seitenaufruf nur eine Abfrage (Titel und Inhalt brauchen beide).
 */
export const orgBySlug = cache(async (slug: string) => {
  const include = withListed();
  const found = await db.organization.findUnique({ where: { slug }, include });
  const meant = meantSlug(slug);
  return found ?? (meant ? db.organization.findFirst({ where: knownAs(meant), include }) : null);
});

export const orgByDomain = cache((host: string) =>
  db.organization.findFirst({ where: { customDomain: host.toLowerCase(), domainVerifiedAt: { not: null } }, include: withListed() }),
);

/** Leitet weiter. Was hinter dem Fragezeichen steht, kommt mit, zum Beispiel Name und Sprache. */
export async function moveTo(path: string, searchParams: PageProps<unknown>["searchParams"], added: Record<string, string> = {}): Promise<never> {
  const kept = Object.entries(await searchParams).flatMap(([key, value]) => (value?.length ? [[key, [value].flat()[0]]] : []));
  const query = new URLSearchParams([...kept, ...Object.entries(added)]);
  redirect(query.size ? `${path}?${query}` : path);
}

/**
 * Zum Link gehört kein Meeting-Typ (mehr), zum Beispiel aus einer alten Mail. Statt „Diese Seite gibt es nicht“ sieht der Kunde,
 * was er bei dieser Organisation buchen kann. Wer nach einer Datei fragt, ist kein Kunde.
 */
export async function leadToOverview(event: string, path: string, searchParams: PageProps<unknown>["searchParams"]): Promise<never> {
  if (!meantSlug(event)) notFound();
  return moveTo(path, searchParams, { [DEAD_LINK]: "1" });
}

/** Titel für Browser, Suchmaschinen und geteilte Links */
export function orgMetadata(org: { name: string; welcomeTitle: string | null; welcomeText: string | null }, voice: Voice): Metadata {
  const tx = pageTexts(voice);
  return { title: { absolute: org.welcomeTitle || tx.bookWith(org.name) }, description: org.welcomeText || tx.bookingPageOf(org.name) };
}

export function eventMetadata(type: { title: string; description: string | null; translation: unknown; listed: boolean; organization: { name: string } }, voice: Voice): Metadata {
  const et = inLanguage(type, voice);
  return {
    title: { absolute: `${et.title} · ${et.organization.name}` },
    description: et.description || pageTexts(voice).bookingPageOf(et.organization.name),
    // Was nur über den Link zu finden sein soll, gehört auch nicht in Suchmaschinen
    robots: et.listed ? undefined : { index: false },
  };
}

/** Persönliche Seiten zu einem Termin: Der Name der Organisation steht im Titel, in Suchmaschinen gehören sie nicht. */
export const privateMetadata = (title: string, org: { name: string }): Metadata => ({ title: { absolute: `${title} · ${org.name}` }, robots: { index: false } });

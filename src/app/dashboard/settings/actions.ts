"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { requireManager } from "@/lib/session";
import { webLinkSchema } from "@/lib/validation";
import { appHost, checkDomainTxt, normalizeDomain } from "@/lib/domains";

export const setCustomDomain = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const domain = normalizeDomain(String(formData.get("domain") ?? ""));
  if (!domain) throw new UserError("Bitte eine gültige Domain angeben, z.B. termine.firma.de");
  if (domain === appHost().replace(/:\d+$/, "")) throw new UserError("Das ist die Adresse der App selbst.");
  if (domain === org.customDomain) return "Diese Domain ist schon eingetragen";
  const taken = await db.organization.findFirst({ where: { customDomain: domain, id: { not: org.id } } });
  if (taken?.domainVerifiedAt) throw new UserError("Diese Domain wird bereits von einer anderen Organisation benutzt.");
  await db.$transaction([
    // Nur eingetragen, aber nie bestätigt: das darf den echten Besitzer nicht aussperren
    db.organization.updateMany({ where: { customDomain: domain, domainVerifiedAt: null }, data: { customDomain: null } }),
    db.organization.update({ where: { id: org.id }, data: { customDomain: domain, domainVerifiedAt: null } }),
  ]);
  revalidatePath("/dashboard/settings");
  return "Domain hinzugefügt";
});

export const verifyCustomDomain = formAction(async (_formData: FormData) => {
  const { org } = await requireManager();
  if (!org.customDomain) return;
  const ok = await checkDomainTxt(org.customDomain, org.domainToken);
  await db.organization.update({ where: { id: org.id }, data: { domainVerifiedAt: ok ? new Date() : null } });
  revalidatePath("/dashboard/settings");
  if (!ok) throw new UserError("Der TXT-Eintrag wurde noch nicht gefunden. DNS-Änderungen brauchen manchmal bis zu einer Stunde.");
  return "Domain ist aktiv";
});

export const removeCustomDomain = formAction(async (_formData: FormData) => {
  const { org } = await requireManager();
  await db.organization.update({ where: { id: org.id }, data: { customDomain: null, domainVerifiedAt: null } });
  revalidatePath("/dashboard/settings");
});

export const saveReminders = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const offsets = formData
    .getAll("reminder")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 7 * 1440);
  await db.organization.update({
    where: { id: org.id },
    data: { reminderOffsetsMin: [...new Set(offsets)].sort((a, b) => b - a) },
  });
  revalidatePath("/dashboard/settings");
});

export const saveLegalLinks = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const [imprintUrl, privacyUrl] = ["imprintUrl", "privacyUrl"].map((name) => {
    const value = String(formData.get(name) ?? "").trim();
    if (!value) return null;
    const link = webLinkSchema.safeParse(value);
    if (!link.success) throw new UserError("Bitte vollständige Links angeben, z.B. https://www.firma.de/impressum");
    return link.data;
  });
  await db.organization.update({ where: { id: org.id }, data: { imprintUrl, privacyUrl } });
  revalidatePath("/dashboard/settings");
});

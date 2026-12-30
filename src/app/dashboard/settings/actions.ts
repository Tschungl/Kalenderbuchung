"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { changes, note } from "@/lib/activity";
import { appHost } from "@/lib/appUrl";
import { deleteOrganization } from "@/lib/closing";
import { RETENTION_GRACE_MS, countExpired } from "@/lib/customerData";
import { OPEN_LIMITS } from "@/lib/customerLimit";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { formatDateTime } from "@/lib/mail";
import { RETENTION_MONTHS } from "@/lib/retention";
import { requireManager } from "@/lib/session";
import { both } from "@/lib/texts/team";
import type { Locale } from "@/lib/texts/voice";
import { webLinkSchema } from "@/lib/validation";
import { checkDomainTxt, normalizeDomain } from "@/lib/domains";

export const setCustomDomain = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const domain = normalizeDomain(String(formData.get("domain") ?? ""));
  if (!domain) throw new UserError("Bitte eine gültige Domain angeben, z.B. termine.firma.de", "Please enter a valid domain, e.g. appointments.company.com");
  if (domain === appHost().replace(/:\d+$/, "")) throw new UserError("Das ist die Adresse der App selbst.", "That is the address of the app itself.");
  if (domain === org.customDomain) return both("Diese Domain ist schon eingetragen", "This domain has already been added");
  const taken = await db.organization.findFirst({ where: { customDomain: domain, id: { not: org.id } } });
  if (taken?.domainVerifiedAt) throw new UserError("Diese Domain wird bereits von einer anderen Organisation benutzt.", "This domain is already used by another organisation.");
  await db.$transaction([
    // Nur eingetragen, aber nie bestätigt: das darf den echten Besitzer nicht aussperren
    db.organization.updateMany({ where: { customDomain: domain, domainVerifiedAt: null }, data: { customDomain: null } }),
    db.organization.update({ where: { id: org.id }, data: { customDomain: domain, domainVerifiedAt: null } }),
  ]);
  await note(org.id, user, { area: "einstellungen", text: both(`hat die Domain ${domain} eingetragen`, `added the domain ${domain}`) });
  revalidatePath("/dashboard/settings");
  return both("Domain hinzugefügt", "Domain added");
});

export const verifyCustomDomain = formAction(async (_formData: FormData) => {
  const { org, user } = await requireManager();
  if (!org.customDomain) return;
  const ok = await checkDomainTxt(org.customDomain, org.domainToken);
  await db.organization.update({ where: { id: org.id }, data: { domainVerifiedAt: ok ? new Date() : null } });
  revalidatePath("/dashboard/settings");
  if (!ok) throw new UserError("Der TXT-Eintrag wurde noch nicht gefunden. DNS-Änderungen brauchen manchmal bis zu einer Stunde.", "The TXT record has not been found yet. DNS changes can take up to an hour.");
  if (!org.domainVerifiedAt) await note(org.id, user, { area: "einstellungen", text: both(`hat die Domain ${org.customDomain} in Betrieb genommen`, `activated the domain ${org.customDomain}`) });
  return both("Domain ist aktiv", "Domain is active");
});

export const removeCustomDomain = formAction(async (_formData: FormData) => {
  const { org, user } = await requireManager();
  await db.organization.update({ where: { id: org.id }, data: { customDomain: null, domainVerifiedAt: null } });
  if (org.customDomain) await note(org.id, user, { area: "einstellungen", text: both(`hat die Domain ${org.customDomain} entfernt`, `removed the domain ${org.customDomain}`) });
  revalidatePath("/dashboard/settings");
});

export const saveReminders = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const offsets = formData
    .getAll("reminder")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 7 * 1440);
  const data = { reminderOffsetsMin: [...new Set(offsets)].sort((a, b) => b - a) };
  await db.organization.update({ where: { id: org.id }, data });
  if (changes({ reminderOffsetsMin: both("Erinnerungen", "reminders") }, org, data)) await note(org.id, user, { area: "einstellungen", text: both("hat die Erinnerungen geändert", "changed the reminders") });
  revalidatePath("/dashboard/settings");
});

/** So viel passt unter eine Mail */
const MAX_FOOTER = 1000;
const LEGAL_FIELDS = { imprintUrl: both("Impressum", "Legal notice"), privacyUrl: both("Datenschutz", "Privacy policy"), mailFooter: both("Angaben unter E-Mails", "Company details in emails") };

export const saveLegalLinks = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const mailFooter = String(formData.get("mailFooter") ?? "").trim() || null;
  if (mailFooter && mailFooter.length > MAX_FOOTER) throw new UserError(`Die Angaben unter E-Mails sind zu lang, höchstens ${MAX_FOOTER} Zeichen.`, `The company details in emails are too long, ${MAX_FOOTER} characters at most.`);
  const [imprintUrl, privacyUrl] = ["imprintUrl", "privacyUrl"].map((name) => {
    const value = String(formData.get(name) ?? "").trim();
    if (!value) return null;
    const link = webLinkSchema.safeParse(value);
    if (!link.success) throw new UserError("Bitte vollständige Links angeben, z.B. https://www.firma.de/impressum", "Please enter complete links, e.g. https://www.company.com/legal");
    return link.data;
  });
  const data = { imprintUrl, privacyUrl, mailFooter };
  await db.organization.update({ where: { id: org.id }, data });
  const changed = changes(LEGAL_FIELDS, org, data);
  if (changed) await note(org.id, user, { area: "einstellungen", text: both(`hat die Pflichtangaben geändert: ${changed.de}`, `changed the legal details: ${changed.en}`) });
  revalidatePath("/dashboard/settings");
});

export const saveDataPolicy = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const chosen = Number(formData.get("retention"));
  const months = Object.hasOwn(RETENTION_MONTHS, chosen) ? chosen : null;
  const changed = months !== org.retentionMonths;
  const membersSeeAll = formData.get("ownOnly") !== "on";
  await db.organization.update({ where: { id: org.id }, data: { membersSeeAll, ...(changed && { retentionMonths: months, retentionSetAt: months ? new Date() : null }) } });
  if (changed) await note(org.id, user, { area: "einstellungen", text: both(`hat eingestellt, dass Kundendaten ${months ? RETENTION_MONTHS[months].de.replace("Nach", "nach") : "nicht automatisch"} gelöscht werden`, `set customer data to ${months ? `be deleted ${RETENTION_MONTHS[months].en.replace("After", "after")}` : "not be deleted automatically"}`) });
  if (membersSeeAll !== org.membersSeeAll) await note(org.id, user, { area: "einstellungen", text: both(`hat eingestellt, dass Mitglieder ${membersSeeAll ? "alle" : "nur ihre eigenen"} Termine und Kunden sehen`, `set members to see ${membersSeeAll ? "all" : "only their own"} appointments and customers`) });
  revalidatePath("/dashboard", "layout");
  const affected = changed && months ? await countExpired(org.id, months) : 0;
  if (!affected) return;
  const from = (locale: Locale) => formatDateTime(new Date(Date.now() + RETENTION_GRACE_MS), user.timeZone, locale);
  return both(`Gespeichert. Die Kundendaten aus ${affected === 1 ? "einem Termin" : `${affected.toLocaleString("de-DE")} Terminen`} werden ab ${from("de-DE")} gelöscht. Bis dahin kannst du das noch ändern.`, `Saved. The customer data from ${affected === 1 ? "one appointment" : `${affected.toLocaleString("en-GB")} appointments`} will be deleted from ${from("en-GB")}. Until then, you can still change this.`);
});

export const saveBookingLimit = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const chosen = Number(formData.get("maxOpen"));
  const maxOpenPerCustomer = OPEN_LIMITS.includes(chosen) ? chosen : null;
  await db.organization.update({ where: { id: org.id }, data: { maxOpenPerCustomer } });
  if (maxOpenPerCustomer !== org.maxOpenPerCustomer) {
    await note(org.id, user, {
      area: "einstellungen",
      text: maxOpenPerCustomer
        ? both(`hat eingestellt, dass Kunden höchstens ${maxOpenPerCustomer} offene Termine haben können`, `set the limit of upcoming appointments per customer to ${maxOpenPerCustomer}`)
        : both("hat die Obergrenze für offene Termine je Kunde ausgeschaltet", "turned off the limit of upcoming appointments per customer"),
    });
  }
  revalidatePath("/dashboard/settings");
});

/** Zur Bestätigung muss der Name der Organisation eingetippt werden */
export const deleteOwnOrganization = formAction(async (formData: FormData) => {
  const { org, membership } = await requireManager();
  if (membership.role !== "OWNER") throw new UserError("Nur Inhaber können die Organisation löschen.", "Only owners can delete the organisation.");
  const same = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  if (same(String(formData.get("confirm") ?? "")) !== same(org.name)) throw new UserError("Der Name stimmt nicht.", "The name is not correct.");
  await deleteOrganization(org.id);
  revalidatePath("/", "layout");
  redirect("/dashboard");
});

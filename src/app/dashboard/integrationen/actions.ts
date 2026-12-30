"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { alertOwners } from "@/lib/accessAlert";
import { at, note } from "@/lib/activity";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { requireManager, requireMember } from "@/lib/session";
import { getT } from "@/lib/teamLanguage";
import { both } from "@/lib/texts/team";
import { disconnectZoom } from "@/lib/zoom";
import { KEY_LIFETIMES, generateApiKey } from "@/lib/integrations/apiKeys";
import { WEBHOOK_EVENTS, deliverWebhook, newWebhookSecret } from "@/lib/integrations/webhooks";
import { isPublicUrl } from "@/lib/security/outbound";
import { take } from "@/lib/security/rateLimit";

const PATH = "/dashboard/integrationen";
const PAGE = { label: both("Integrationen ansehen", "View integrations"), path: PATH };

/** Nur der Name des Servers: In der übrigen Adresse steckt bei manchen Diensten ein geheimer Schlüssel. */
const serverOf = (url: string) => new URL(url).host;

export const createWebhook = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const url = z.string().trim().url().max(500).parse(formData.get("url"));
  if (!isPublicUrl(url)) throw new UserError("Bitte eine öffentliche https-Adresse angeben.", "Please enter a public https address.");
  const events = formData.getAll("events").map(String).filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (events.length === 0) throw new UserError("Mindestens ein Ereignis auswählen.", "Select at least one event.");
  if ((await db.webhook.count({ where: { organizationId: org.id } })) >= 10) throw new UserError("Maximal 10 Webhooks.", "10 webhooks at most.");
  await db.webhook.create({ data: { organizationId: org.id, url, events, secret: newWebhookSecret() } });
  await note(org.id, user, { area: "integrationen", text: both(`hat einen Webhook an ${serverOf(url)} angelegt`, `created a webhook to ${serverOf(url)}`) });
  await alertOwners(org, user, { title: both("Neuer Webhook", "New webhook"), text: both(`einen Webhook an ${serverOf(url)} angelegt. Er schickt Angaben zu Buchungen dorthin, auch Namen und Adressen der Kunden.`, `created a webhook to ${serverOf(url)}. It sends booking details there, including customers’ names and addresses.`), page: PAGE, undo: both("lösche den Webhook", "delete the webhook") });
  revalidatePath(PATH);
  return both("Webhook angelegt", "Webhook created");
});

export const toggleWebhook = formAction(async (id: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const hook = await db.webhook.findFirst({ where: { id, organizationId: org.id } });
  if (hook) {
    await db.webhook.update({ where: { id }, data: { active: !hook.active } });
    await note(org.id, user, { area: "integrationen", text: both(`hat den Webhook an ${serverOf(hook.url)} ${hook.active ? "pausiert" : "wieder eingeschaltet"}`, `${hook.active ? "paused" : "reactivated"} the webhook to ${serverOf(hook.url)}`) });
  }
  revalidatePath(PATH);
});

export const deleteWebhook = formAction(async (id: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const hook = await db.webhook.findFirst({ where: { id, organizationId: org.id }, select: { url: true } });
  const { count } = await db.webhook.deleteMany({ where: { id, organizationId: org.id } });
  if (hook && count) await note(org.id, user, { area: "integrationen", text: both(`hat den Webhook an ${serverOf(hook.url)} gelöscht`, `deleted the webhook to ${serverOf(hook.url)}`) });
  revalidatePath(PATH);
});

/** Schickt ein Testereignis an genau diesen Webhook. */
export const testWebhook = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  if (!take("webhookTest", org.id).ok) throw new UserError("Das waren viele Tests. Bitte in ein paar Minuten noch einmal versuchen.", "That was a lot of tests. Please try again in a few minutes.");
  const hook = await db.webhook.findFirst({ where: { id, organizationId: org.id } });
  if (!hook) throw new UserError("Diesen Webhook gibt es nicht mehr.", "This webhook no longer exists.");
  const error = await deliverWebhook(hook, "test", { message: (await getT())("Testaufruf aus dem Dashboard", "Test call from the dashboard"), organization: org.slug });
  revalidatePath(PATH);
  if (error) throw new UserError(`Der Testaufruf kam nicht an: ${error}`, `The test call did not arrive: ${error}`);
  return both("Testaufruf ist angekommen", "The test call has arrived");
});

export type NewKeyState = { key?: string; error?: string };

export async function createApiKey(_prev: NewKeyState, formData: FormData): Promise<NewKeyState> {
  const t = await getT();
  const { org, user } = await requireManager();
  const name = z.string().trim().min(1).max(80).safeParse(formData.get("name"));
  if (!name.success) return { error: t("Bitte einen Namen angeben.", "Please enter a name.") };
  const readOnly = formData.get("readOnly") === "on";
  const days = formData.get("days") || null;
  if (days && !Object.hasOwn(KEY_LIFETIMES, String(days))) return { error: t("Bitte wähle aus, wie lange der Schlüssel gilt.", "Please choose how long the key is valid.") };
  const expiresAt = days && new Date(Date.now() + Number(days) * 86_400_000);
  const { key, prefix, hash } = generateApiKey();
  await db.apiKey.create({ data: { organizationId: org.id, name: name.data, prefix, hash, readOnly, expiresAt, createdById: user.id } });
  await note(org.id, user, { area: "integrationen", text: both(`hat den API-Schlüssel „${name.data}“ angelegt${readOnly ? ", nur zum Lesen" : ""}${expiresAt ? `, gültig bis ${at(expiresAt)}` : ""}`, `created the API key “${name.data}”${readOnly ? ", read only" : ""}${expiresAt ? `, valid until ${at(expiresAt)}` : ""}`) });
  const allowed = readOnly ? both("alle Buchungen und Kunden lesen, aber nichts ändern", "read all bookings and customers, but not change anything") : both("alle Buchungen und Kunden lesen, Termine buchen und absagen", "read all bookings and customers, and book and cancel appointments");
  await alertOwners(org, user, { title: both("Neuer API-Schlüssel", "New API key"), text: both(`den API-Schlüssel „${name.data}“ angelegt. Damit kann ein anderes Programm ${allowed.de}.`, `created the API key “${name.data}”. With it, another program can ${allowed.en}.`), page: PAGE, undo: both("widerrufe den Schlüssel", "revoke the key") });
  revalidatePath(PATH);
  return { key };
}

export const deleteApiKey = formAction(async (id: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const key = await db.apiKey.findFirst({ where: { id, organizationId: org.id }, select: { name: true } });
  const { count } = await db.apiKey.deleteMany({ where: { id, organizationId: org.id } });
  if (key && count) await note(org.id, user, { area: "integrationen", text: both(`hat den API-Schlüssel „${key.name}“ widerrufen`, `revoked the API key “${key.name}”`) });
  revalidatePath(PATH);
});

export const disconnectZoomAction = formAction(async (_formData: FormData) => {
  const { user } = await requireMember();
  await disconnectZoom(user.id);
  revalidatePath(PATH);
});

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { requireManager, requireMember } from "@/lib/session";
import { disconnectZoom } from "@/lib/zoom";
import { generateApiKey } from "@/lib/integrations/apiKeys";
import { WEBHOOK_EVENTS, deliverWebhook, newWebhookSecret } from "@/lib/integrations/webhooks";
import { isPublicUrl } from "@/lib/security/outbound";
import { take } from "@/lib/security/rateLimit";

const PATH = "/dashboard/integrationen";

export const createWebhook = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const url = z.string().trim().url().max(500).parse(formData.get("url"));
  if (!isPublicUrl(url)) throw new UserError("Bitte eine öffentliche https-Adresse angeben.");
  const events = formData.getAll("events").map(String).filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (events.length === 0) throw new UserError("Mindestens ein Ereignis auswählen.");
  if ((await db.webhook.count({ where: { organizationId: org.id } })) >= 10) throw new UserError("Maximal 10 Webhooks.");
  await db.webhook.create({ data: { organizationId: org.id, url, events, secret: newWebhookSecret() } });
  revalidatePath(PATH);
  return "Webhook angelegt";
});

export const toggleWebhook = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  const hook = await db.webhook.findFirst({ where: { id, organizationId: org.id } });
  if (hook) await db.webhook.update({ where: { id }, data: { active: !hook.active } });
  revalidatePath(PATH);
});

export const deleteWebhook = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  await db.webhook.deleteMany({ where: { id, organizationId: org.id } });
  revalidatePath(PATH);
});

/** Schickt ein Testereignis an genau diesen Webhook. */
export const testWebhook = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  if (!take("webhookTest", org.id).ok) throw new UserError("Das waren viele Tests. Bitte in ein paar Minuten noch einmal versuchen.");
  const hook = await db.webhook.findFirst({ where: { id, organizationId: org.id } });
  if (!hook) throw new UserError("Diesen Webhook gibt es nicht mehr.");
  const error = await deliverWebhook(hook, "test", { message: "Testaufruf aus dem Dashboard", organization: org.slug });
  revalidatePath(PATH);
  if (error) throw new UserError(`Der Testaufruf kam nicht an: ${error}`);
  return "Testaufruf ist angekommen";
});

export type NewKeyState = { key?: string; error?: string };

export async function createApiKey(_prev: NewKeyState, formData: FormData): Promise<NewKeyState> {
  const { org, user } = await requireManager();
  const name = z.string().trim().min(1).max(80).safeParse(formData.get("name"));
  if (!name.success) return { error: "Bitte einen Namen angeben." };
  const { key, prefix, hash } = generateApiKey();
  await db.apiKey.create({ data: { organizationId: org.id, name: name.data, prefix, hash, createdById: user.id } });
  revalidatePath(PATH);
  return { key };
}

export const deleteApiKey = formAction(async (id: string, _formData: FormData) => {
  const { org } = await requireManager();
  await db.apiKey.deleteMany({ where: { id, organizationId: org.id } });
  revalidatePath(PATH);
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
  revalidatePath(PATH);
});

export const disconnectZoomAction = formAction(async (_formData: FormData) => {
  const { user } = await requireMember();
  await disconnectZoom(user.id);
  revalidatePath(PATH);
});

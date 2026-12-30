"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { signIn } from "@/auth";
import { MS_PROVIDER, type CalendarProvider } from "@/lib/calendarAccounts";
import { disconnectAccount, saveCalendarChoice } from "@/lib/calendarSettings";
import { formAction } from "@/lib/formAction";
import { requireMember } from "@/lib/session";
import { both } from "@/lib/texts/team";

const ChoiceSchema = z.object({
  busy: z.record(z.string(), z.array(z.string().max(1024)).max(300)),
  target: z.object({ accountId: z.string(), calendarId: z.string().max(1024) }),
});

export const saveCalendars = formAction(async (formData: FormData) => {
  const { user } = await requireMember();
  await saveCalendarChoice(user.id, ChoiceSchema.parse(JSON.parse(String(formData.get("choice")))));
  revalidatePath("/dashboard", "layout");
  return both("Kalender gespeichert", "Calendars saved");
});

export const disconnectCalendar = formAction(async (accountId: string, _formData: FormData) => {
  const { user } = await requireMember();
  await disconnectAccount(user.id, accountId);
  revalidatePath("/dashboard", "layout");
});

/** Weiteres Konto verbinden oder den Zugriff für ein bestehendes erneuern (dann mit dessen Adresse). */
export async function connectCalendar(provider: CalendarProvider, email: string | null) {
  await requireMember();
  const microsoft = provider === "microsoft";
  const request = new URLSearchParams({
    // Google fragt nur mit „consent“ nach dem Kalender und gibt nur dann einen dauerhaften Zugang heraus
    prompt: microsoft ? "select_account" : email ? "consent" : "consent select_account",
    ...(email && { login_hint: email }),
  });
  await signIn(microsoft ? MS_PROVIDER : "google", { redirectTo: "/dashboard/availability#kalender" }, request);
}

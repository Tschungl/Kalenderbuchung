"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { deleteAccount } from "@/lib/closing";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { currentSessionToken } from "@/lib/session";
import { both, teamTexts } from "@/lib/texts/team";
import { readLanguage } from "@/lib/texts/voice";
import { nameSchema } from "@/lib/validation";

async function signedInUser() {
  const user = (await auth())?.user;
  if (!user?.id) redirect("/login");
  return user;
}

export const saveName = formAction(async (formData: FormData) => {
  const { id } = await signedInUser();
  await db.user.update({ where: { id }, data: { name: nameSchema.parse(formData.get("name")) } });
  revalidatePath("/dashboard", "layout");
});

/** Gilt für das Dashboard und für Mails an diese Person. Kunden betrifft es nicht. */
export const saveLanguage = formAction(async (formData: FormData) => {
  const { id } = await signedInUser();
  const language = readLanguage(formData.get("language"));
  if (!language) throw new UserError("Bitte wähle eine Sprache.", "Please choose a language.");
  await db.user.update({ where: { id }, data: { language } });
  revalidatePath("/dashboard", "layout");
  // Das Formular kam noch in der alten Sprache, die Meldung erscheint schon in der neuen
  const saved = teamTexts(language)("Dein Dashboard ist jetzt auf Deutsch", "Your dashboard is now in English");
  return both(saved, saved);
});

export const signOutElsewhere = formAction(async (_formData: FormData) => {
  const { id } = await signedInUser();
  await db.session.deleteMany({ where: { userId: id, sessionToken: { not: (await currentSessionToken()) ?? undefined } } });
  revalidatePath("/dashboard/konto");
  return both("Alle anderen Geräte sind abgemeldet", "All other devices have been signed out");
});

/** Zur Bestätigung muss die eigene E-Mail-Adresse eingetippt werden */
export const deleteOwnAccount = formAction(async (formData: FormData) => {
  const { id, email } = await signedInUser();
  if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== (email ?? "").toLowerCase()) throw new UserError("Die E-Mail-Adresse stimmt nicht.", "The email address is not correct.");
  await deleteAccount(id);
  await signOut({ redirectTo: "/login?geloescht=1" });
});

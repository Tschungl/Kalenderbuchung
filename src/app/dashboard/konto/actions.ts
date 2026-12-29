"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { deleteAccount } from "@/lib/closing";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { currentSessionToken } from "@/lib/session";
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

export const signOutElsewhere = formAction(async (_formData: FormData) => {
  const { id } = await signedInUser();
  await db.session.deleteMany({ where: { userId: id, sessionToken: { not: (await currentSessionToken()) ?? undefined } } });
  revalidatePath("/dashboard/konto");
  return "Alle anderen Geräte sind abgemeldet";
});

/** Zur Bestätigung muss die eigene E-Mail-Adresse eingetippt werden */
export const deleteOwnAccount = formAction(async (formData: FormData) => {
  const { id, email } = await signedInUser();
  if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== (email ?? "").toLowerCase()) throw new UserError("Die E-Mail-Adresse stimmt nicht.");
  await deleteAccount(id);
  await signOut({ redirectTo: "/login?geloescht=1" });
});

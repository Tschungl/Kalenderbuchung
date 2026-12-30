"use server";

import { UserError, formAction } from "@/lib/formAction";
import { isOperator } from "@/lib/operator";
import { requireMember } from "@/lib/session";
import { mail } from "@/lib/setupCheck";

/** Geht immer an die eigene Adresse, nie an eine eingetippte */
export const sendTestMail = formAction(async (_formData: FormData) => {
  const { user } = await requireMember();
  if (!isOperator(user)) throw new UserError("Dafür fehlt dir die Berechtigung.", "You don’t have permission to do this.");
  const { state, text } = await mail(user.email!);
  if (state !== "ok") throw new UserError(text);
  return text;
});

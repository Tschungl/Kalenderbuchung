"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { note } from "@/lib/activity";
import { eraseCustomer } from "@/lib/customerData";
import { findCustomer } from "@/lib/customers";
import { UserError, formAction } from "@/lib/formAction";
import { accessOf, requireManager } from "@/lib/session";

export const deleteCustomerData = formAction(async (id: string, _formData: FormData) => {
  const ctx = await requireManager();
  const customer = await findCustomer(accessOf(ctx), id);
  if (!customer) throw new UserError("Diese Daten sind schon gelöscht.");
  await eraseCustomer(ctx.org.id, customer);
  await note(ctx.org.id, ctx.user, { area: "kunden", text: "hat alle Daten eines Kunden gelöscht" });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/kunden?geloescht=1");
});

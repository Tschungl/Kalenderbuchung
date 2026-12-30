"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { note } from "@/lib/activity";
import { eraseCustomer } from "@/lib/customerData";
import { findCustomer } from "@/lib/customers";
import { UserError, formAction } from "@/lib/formAction";
import { accessOf, requireManager } from "@/lib/session";
import { both } from "@/lib/texts/team";

export const deleteCustomerData = formAction(async (id: string, _formData: FormData) => {
  const ctx = await requireManager();
  const customer = await findCustomer(accessOf(ctx), id);
  if (!customer) throw new UserError("Diese Daten sind schon gelöscht.", "This data has already been deleted.");
  await eraseCustomer(ctx.org.id, customer);
  await note(ctx.org.id, ctx.user, { area: "kunden", text: both("hat alle Daten eines Kunden gelöscht", "deleted all data of a customer") });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/kunden?geloescht=1");
});

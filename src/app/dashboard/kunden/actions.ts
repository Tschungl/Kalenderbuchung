"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eraseCustomer } from "@/lib/customerData";
import { findCustomer } from "@/lib/customers";
import { UserError, formAction } from "@/lib/formAction";
import { accessOf, requireManager } from "@/lib/session";

export const deleteCustomerData = formAction(async (id: string, _formData: FormData) => {
  const ctx = await requireManager();
  const customer = await findCustomer(accessOf(ctx), id);
  if (!customer) throw new UserError("Diese Daten sind schon gelöscht.");
  await eraseCustomer(ctx.org.id, customer.email);
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/kunden?geloescht=1");
});

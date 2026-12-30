"use server";

import { revalidatePath } from "next/cache";
import { at, noteBooking } from "@/lib/activity";
import { UserError, formAction } from "@/lib/formAction";
import { confirmRequest, declineRequest, findRequest } from "@/lib/requests";
import { editorOf } from "@/lib/session";
import { both } from "@/lib/texts/team";

/**
 * Antworten auf eine Anfrage, aus dem Dashboard und über den geheimen Link in der Mail. Wer ihn hat, darf
 * antworten, auch ohne Anmeldung. Das Formular schickt die angezeigte Zeit mit: Wählt der Kunde in diesem
 * Moment eine andere, bestätigt niemand etwas, das er nicht gesehen hat.
 */
async function shownRequest(token: string, formData: FormData) {
  const request = await findRequest({ approvalToken: token });
  if (!request) throw new UserError("Diese Anfrage gibt es nicht mehr.", "This request no longer exists.");
  if (request.startTime.toISOString() !== formData.get("start")) throw new UserError("Der Kunde hat inzwischen eine andere Zeit gewählt. Lade die Seite bitte neu.", "The customer has chosen another time in the meantime. Please reload the page.");
  return { request, by: (await editorOf(request)) ?? undefined };
}

export const acceptRequest = formAction(async (token: string, formData: FormData) => {
  const { request, by } = await shownRequest(token, formData);
  await confirmRequest(request, by);
  await noteBooking(request, by, both(`hat die Anfrage für den ${at(request.startTime)} bestätigt`, `confirmed the request for ${at(request.startTime)}`));
  revalidatePath("/", "layout");
  return both("Termin bestätigt", "Appointment confirmed");
});

export const refuseRequest = formAction(async (token: string, formData: FormData) => {
  const { request, by } = await shownRequest(token, formData);
  await declineRequest(request, { closedBy: "HOST", by, reason: String(formData.get("reason") ?? "").slice(0, 500) });
  await noteBooking(request, by, both(`hat die Anfrage für den ${at(request.startTime)} abgelehnt`, `declined the request for ${at(request.startTime)}`));
  revalidatePath("/", "layout");
  return both("Anfrage abgelehnt", "Request declined");
});

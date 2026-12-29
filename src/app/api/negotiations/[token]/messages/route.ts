import { z } from "zod";
import { customerRoute } from "@/lib/customerRoute";
import { db } from "@/lib/db";
import { runNegotiationTurn } from "@/lib/negotiation/agent";
import { readJson } from "@/lib/security/http";
import { CustomerError } from "@/lib/texts/errors";

const Body = z.object({ message: z.string().trim().min(1).max(1000) });

/** POST /api/negotiations/:token/messages  ->  weitere Kundennachricht */
export const POST = customerRoute("message", async (req, { params }: { params: Promise<{ token: string }> }) => {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new CustomerError((tx) => tx.messageMissing);
  const neg = await db.negotiation.findUnique({ where: { token: (await params).token }, select: { id: true } });
  if (!neg) throw new CustomerError((tx) => tx.chatNotFound, 404);
  return runNegotiationTurn(neg.id, parsed.data.message);
});

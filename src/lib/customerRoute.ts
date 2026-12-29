import { NextResponse } from "next/server";
import { limited, pageLanguage } from "@/lib/security/http";
import type { RULES } from "@/lib/security/rateLimit";
import { CustomerError, errorTexts, type ErrorText } from "@/lib/texts/errors";

/**
 * Hülle für die Schnittstellen der Buchungsseite: begrenzt die Anfragen und meldet Fehler einheitlich, in der
 * Sprache, die der Kunde gerade sieht.
 */
export function customerRoute<C>(rule: keyof typeof RULES, handler: (req: Request, ctx: C) => Promise<Response | object>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    const failed = (text: ErrorText, status: number) => NextResponse.json({ error: text(errorTexts(pageLanguage(req))) }, { status });
    const blocked = limited(req, rule);
    if (blocked) return blocked;
    try {
      const result = await handler(req, ctx);
      return result instanceof Response ? result : NextResponse.json(result);
    } catch (err) {
      if (err instanceof CustomerError) return failed(err.text, err.status);
      console.error(`[${rule}]`, err);
      return failed((tx) => tx.unexpected, 500);
    }
  };
}

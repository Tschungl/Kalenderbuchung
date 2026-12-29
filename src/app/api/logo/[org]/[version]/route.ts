import { db } from "@/lib/db";
import { limited } from "@/lib/security/http";

/** Hochgeladenes Logo einer Organisation, öffentlich wie die Buchungsseite selbst */
export async function GET(req: Request, { params }: { params: Promise<{ org: string; version: string }> }) {
  const blocked = limited(req, "logo");
  if (blocked) return blocked;
  const { org, version } = await params;
  const logo = await db.organizationLogo.findUnique({ where: { organizationId: org } });
  if (!logo) return new Response(null, { status: 404 });
  // Ältere Mails zeigen auf eine frühere Fassung und bekommen das heutige Logo
  const current = logo.version === version;
  return new Response(logo.data, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": current ? "public, max-age=31536000, immutable" : "public, max-age=300",
    },
  });
}

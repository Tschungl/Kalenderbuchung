import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { OWN_DOMAIN, appHost, appUrl } from "@/lib/appUrl";
import { securityHeaders } from "@/lib/security/headers";

/**
 * Läuft vor jeder Seite:
 *
 * 1. Nullzeichen in der Adresse und Hosts, die keine sind, schicken nur Angreifer.
 * 2. Eigene Domains: Anfragen an einen fremden Host (z.B. termine.firma.de) werden auf
 *    /site/<host>/… umgeschrieben. Die Seite dort sucht die Organisation zur Domain.
 *    Technische Pfade (API, Assets, Buchungs-Links) laufen unverändert durch. Damit sie dort nichts von
 *    einer anderen Organisation zeigen, erfahren die Seiten die Adresse (siehe BrandedPage).
 * 3. Sicherheits-Kopfzeilen: Next.js liest die Einmal-Kennung aus der Anfrage und setzt sie
 *    an seine Skripte. Eingeschleuste Skripte haben sie nicht und werden vom Browser gesperrt.
 */
/** Ein einzelner Abschnitt fehlt hier und unten: Auch ein Meeting-Typ kann „Verhandlung“ oder „Onboarding“ heißen. */
const PASS_THROUGH = /^\/(api|_next|booking|verhandlung|embed)\/|^\/(favicon\.ico|embed\.js|robots\.txt)$/;
/** Anmeldung und Verwaltung gibt es nur unter der Adresse der App */
const APP_ONLY = /^\/(dashboard|invite|api\/auth|api\/integrations|booking\/anfrage|verhandlung\/freigabe)\//;

const HOST = /^[\w.:[\]-]*$/;
const first = (value: string | null) => (value ?? "").split(",")[0].trim().toLowerCase();

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const host = first(req.headers.get("x-forwarded-host")) || first(req.headers.get("host"));
  if (`${pathname}${search}`.includes("%00") || !HOST.test(host)) return new NextResponse("Ungültige Adresse", { status: 400 });
  const hostname = host.replace(/:\d+$/, "");
  const ownDomain = !!host && host !== appHost() && !["localhost", "127.0.0.1", "app"].includes(hostname);
  if (ownDomain && APP_ONLY.test(pathname)) return NextResponse.redirect(`${appUrl()}${pathname}${search}`);
  // Das Ziel der Umschreibung ist keine Adresse für Besucher. Darüber wären sonst die Seiten jeder anderen Domain zu sehen.
  if (ownDomain && pathname.startsWith("/site/")) return new NextResponse(null, { status: 404 });

  const secure = (first(req.headers.get("x-forwarded-proto")) || req.nextUrl.protocol.replace(":", "")) === "https";
  const headers = securityHeaders({
    pathname,
    nonce: randomBytes(16).toString("base64"),
    secure,
    dev: process.env.NODE_ENV === "development",
  });
  const request = { headers: new Headers(req.headers) };
  request.headers.set("Content-Security-Policy", headers["Content-Security-Policy"]);
  request.headers.delete(OWN_DOMAIN);
  if (ownDomain) request.headers.set(OWN_DOMAIN, `https://${hostname}${pathname}${search}`);

  let res: NextResponse;
  if (ownDomain && !PASS_THROUGH.test(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = `/site/${hostname}${pathname === "/" ? "" : pathname}`;
    res = NextResponse.rewrite(url, { request });
  } else {
    res = NextResponse.next({ request });
  }
  for (const [name, value] of Object.entries(headers)) res.headers.set(name, value);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};

import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { securityHeaders } from "@/lib/security/headers";

/**
 * Läuft vor jeder Seite:
 *
 * 1. Nullzeichen in der Adresse schicken nur Angreifer, und die Datenbank lehnt sie ab.
 * 2. Eigene Domains: Anfragen an einen fremden Host (z.B. termine.firma.de) werden auf
 *    /site/<host>/… umgeschrieben. Die Seite dort sucht die Organisation zur Domain.
 *    Technische Pfade (API, Assets, Buchungs-Links) laufen unverändert durch.
 * 3. Sicherheits-Kopfzeilen: Next.js liest die Einmal-Kennung aus der Anfrage und setzt sie
 *    an seine Skripte. Eingeschleuste Skripte haben sie nicht und werden vom Browser gesperrt.
 */
const PASS_THROUGH = /^\/(api|_next|booking|verhandlung|embed|site)(\/|$)|^\/(favicon\.ico|embed\.js|robots\.txt)$/;
/** Anmeldung und Verwaltung gibt es nur unter der Adresse der App */
const APP_ONLY = /^\/(dashboard|login|invite|onboarding|api\/auth|api\/integrations|verhandlung\/freigabe)(\/|$)/;

function appUrl() {
  return (process.env.APP_URL ?? process.env.AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

const first = (value: string | null) => (value ?? "").split(",")[0].trim().toLowerCase();

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (`${pathname}${search}`.includes("%00")) return new NextResponse("Ungültige Adresse", { status: 400 });
  const host = first(req.headers.get("x-forwarded-host")) || first(req.headers.get("host"));
  const hostname = host.replace(/:\d+$/, "");
  const appHost = new URL(appUrl()).host.toLowerCase();
  const ownDomain = !!host && host !== appHost && !["localhost", "127.0.0.1", "app"].includes(hostname);
  if (ownDomain && APP_ONLY.test(pathname)) return NextResponse.redirect(`${appUrl()}${pathname}${search}`);

  const secure = (first(req.headers.get("x-forwarded-proto")) || req.nextUrl.protocol.replace(":", "")) === "https";
  const headers = securityHeaders({
    pathname,
    nonce: randomBytes(16).toString("base64"),
    secure,
    dev: process.env.NODE_ENV === "development",
  });
  const request = { headers: new Headers(req.headers) };
  request.headers.set("Content-Security-Policy", headers["Content-Security-Policy"]);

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

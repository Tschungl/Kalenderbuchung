/** Antwort-Kopfzeilen, die festlegen, was der Browser auf unseren Seiten laden und ausführen darf. */

/** Anmelde-Seiten, zu denen unsere Formulare weiterleiten */
const SIGN_IN_HOSTS = "https://accounts.google.com https://login.microsoftonline.com https://login.live.com https://zoom.us";

/** Seiten mit geheimem Link oder ohne eigenen Inhalt gehören nicht in Suchmaschinen. */
const NOT_INDEXED = /^\/(booking|verhandlung|invite|embed|dashboard|login|onboarding|api)(\/|$)/;

export type HeaderContext = {
  pathname: string;
  /** Einmal-Kennung pro Aufruf: nur Skripte mit dieser Kennung laufen */
  nonce: string;
  /** Aufruf kam über https */
  secure: boolean;
  dev?: boolean;
};

export function contentSecurityPolicy({ pathname, nonce, secure, dev = false }: HeaderContext) {
  if (/^\/api(\/|$)/.test(pathname)) return "default-src 'none'; frame-ancestors 'none'";
  // Nur die Einbettungsseiten dürfen in fremde Webseiten eingebettet werden
  const embeddable = /^\/embed(\/|$)/.test(pathname);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Farben und Breiten stehen als style-Attribut im HTML; eigene <style>-Blöcke sind gesperrt.
    // Die erste Zeile gilt nur für ältere Browser, die -elem und -attr nicht kennen.
    "style-src 'self' 'unsafe-inline'",
    `style-src-elem 'self'${dev ? " 'unsafe-inline'" : ""}`,
    "style-src-attr 'unsafe-inline'",
    // Logos liegen auf den Webseiten der Kunden
    `img-src 'self' data: blob: https:${secure ? "" : " http:"}`,
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    `form-action 'self' ${SIGN_IN_HOSTS}`,
    `frame-ancestors ${embeddable ? "*" : "'self'"}`,
  ].join("; ");
}

export function securityHeaders(ctx: HeaderContext): Record<string, string> {
  const embeddable = /^\/embed(\/|$)/.test(ctx.pathname);
  return {
    "Content-Security-Policy": contentSecurityPolicy(ctx),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    ...(embeddable ? {} : { "X-Frame-Options": "SAMEORIGIN" }),
    ...(NOT_INDEXED.test(ctx.pathname) ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
    ...(ctx.secure ? { "Strict-Transport-Security": "max-age=15552000" } : {}),
    ...(ctx.secure && !embeddable ? { "Cross-Origin-Opener-Policy": "same-origin" } : {}),
  };
}

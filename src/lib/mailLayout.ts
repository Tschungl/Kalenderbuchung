import { appUrl } from "@/lib/appUrl";
import { readableOn, textOn } from "@/lib/branding";
import { splitLinks } from "@/lib/links";
import { pageTexts } from "@/lib/texts/page";
import type { Lang } from "@/lib/texts/voice";

/** Fertige Mail: dieselbe Aussage als Text und als HTML */
export type Mail = { subject: string; text: string; html: string };
/** `replyTo`: Dort kommt an, was jemand auf die Mail antwortet. Ohne Angabe ist es der Absender der App. `calendarFile` hängt als Datei an. */
export type AddressedMail = Mail & { to: string; replyTo?: string; calendarFile?: string };

/** Wer schreibt. Unter Mails an Kunden stehen auch die Pflichtangaben. */
export type MailBrand = { name: string; brandColor: string; logoUrl: string | null; mailFooter?: string | null; imprintUrl?: string | null; privacyUrl?: string | null };

/** Dieselbe Gestaltung für Mails ans eigene Team, ohne Pflichtangaben */
export const forTeam = ({ name, brandColor, logoUrl }: MailBrand): MailBrand => ({ name, brandColor, logoUrl });

type MailLink = { label: string; href: string };

export type MailContent = {
  /** Sprache des Inhalts, ohne Angabe Deutsch */
  lang?: Lang;
  subject: string;
  /** Überschrift in der HTML-Fassung */
  title: string;
  greeting: string;
  paragraphs: string[];
  /** Die Absätze hat der Gastgeber geschrieben. Dann werden Internetadressen darin anklickbar. */
  ownText?: boolean;
  /** Mehrere Termine auf einmal, jeder mit seinen eigenen Links */
  dates?: { label: string; links: MailLink[] }[];
  /** Eckdaten, z.B. Zeit und Ort */
  facts?: { label: string; value: string; href?: string }[];
  /** Hinweise des Gastgebers, abgesetzt unter den Eckdaten */
  hints?: string;
  action?: MailLink;
  /** Weitere Links unter dem Button */
  links?: MailLink[];
  /** Zum Eintragen in den eigenen Kalender. Die reine Textfassung verweist auf die Datei im Anhang, die Links wären dort zu lang. */
  calendar?: { title: string; links: MailLink[]; note: string };
  /** Kleiner Hinweis am Ende */
  note?: string;
};

const APP_BRAND: MailBrand = { name: "Kalenderbuchung", brandColor: "#17604b", logoUrl: null };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = "#15211c";
const SOFT = "#4b5a54";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Nur Web- und Mailadressen werden anklickbar */
const safeHref = (href: string) => (/^(https?:|mailto:|tel:)/i.test(href) ? escapeHtml(href) : "#");

/** Baut Text- und HTML-Fassung. Alle Werte werden maskiert, denn Namen und Nachrichten kommen von Kunden. */
export function renderMail(content: MailContent, brand: MailBrand = APP_BRAND): Mail {
  return { subject: content.subject.replace(/\s+/g, " "), text: plainText(content, brand), html: html(content, brand) };
}

function legalLinks({ imprintUrl, privacyUrl }: MailBrand, lang: Lang): MailLink[] {
  const tx = pageTexts(lang === "en" ? "EN" : "SIE");
  return [...(imprintUrl ? [{ label: tx.imprint, href: imprintUrl }] : []), ...(privacyUrl ? [{ label: tx.privacy, href: privacyUrl }] : [])];
}

function plainText({ lang = "de", greeting, paragraphs, ownText, dates = [], facts = [], hints, action, links = [], calendar, note }: MailContent, brand: MailBrand) {
  const legal = [...(brand.mailFooter ? [brand.mailFooter] : []), ...legalLinks(brand, lang).map((l) => `${l.label}: ${l.href}`)];
  return [
    greeting,
    "",
    paragraphs.join(ownText ? "\n\n" : "\n"),
    ...dates.flatMap((d, i) => [...(d.links.length || i === 0 ? [""] : []), d.label, ...d.links.map((l) => `${l.label}: ${l.href}`)]),
    ...(dates.length ? [""] : []),
    ...facts.map((f) => `${f.label}${/[?:!.]$/.test(f.label) ? "" : ":"} ${f.value}`),
    ...(hints ? ["", hints] : []),
    ...(action || links.length ? [""] : []),
    ...[action, ...links].filter((l) => l !== undefined).map((l) => `${l.label}: ${l.href}`),
    ...(calendar ? ["", calendar.note] : []),
    ...(note ? ["", note] : []),
    ...(legal.length ? ["", "--", ...legal] : []),
  ].join("\n");
}

function html({ lang = "de", subject, title, greeting, paragraphs, ownText, dates = [], facts = [], hints, action, links = [], calendar, note }: MailContent, brand: MailBrand) {
  const onBrand = textOn(brand.brandColor);
  const linkColor = readableOn(brand.brandColor, "#ffffff");
  const lines = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");
  const withLinks = (text: string) =>
    splitLinks(text).map((part, i) => (i % 2 ? `<a href="${safeHref(part)}" style="color:${linkColor}">${escapeHtml(part)}</a>` : lines(part))).join("");
  const p = (text: string, style = "", links = false) =>
    `<p style="margin:0 0 14px;font:400 16px/1.55 ${FONT};color:${INK};${style}">${links ? withLinks(text) : lines(text)}</p>`;
  const textLink = ({ label, href }: MailLink) => `<a href="${safeHref(href)}" style="color:${linkColor}">${escapeHtml(label)}</a>`;
  // Hochgeladene Logos liegen auf dem eigenen Server, in Mails braucht es dafür die volle Adresse
  const logo = brand.logoUrl?.startsWith("/") ? appUrl() + brand.logoUrl : brand.logoUrl;
  const mark = logo
    ? `<img src="${safeHref(logo)}" width="32" height="32" alt="" style="border-radius:16px;vertical-align:middle;margin-right:10px;background:#ffffff">`
    : "";
  const factRows = facts
    .map(({ label, value, href }) => {
      const text = lines(value);
      const shown = href ? `<a href="${safeHref(href)}" style="color:${linkColor}">${text}</a>` : text;
      const labelFont = `font:400 14px/1.5 ${FONT};color:${SOFT}`;
      const valueFont = `font:600 15px/1.5 ${FONT};color:${INK};word-break:break-word`;
      // Lange Beschriftungen, z.B. eigene Fragen, stehen über der Antwort statt daneben
      if (label.length > 18) return `<tr><td colspan="2" style="padding:6px 0;${valueFont}"><span style="display:block;${labelFont}">${escapeHtml(label)}</span>${shown}</td></tr>`;
      return (
        `<tr><td style="padding:6px 16px 6px 0;${labelFont};vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td>` +
        `<td style="padding:6px 0;${valueFont}">${shown}</td></tr>`
      );
    })
    .join("");
  const legal = [...(brand.mailFooter ? [lines(brand.mailFooter)] : []), legalLinks(brand, lang).map((l) => `<a href="${safeHref(l.href)}" style="color:${SOFT}">${escapeHtml(l.label)}</a>`).join(" &nbsp; ")].filter(Boolean);
  const dateRows = dates
    .map(
      ({ label, links: own }) =>
        `<tr><td style="padding:10px 0;border-top:1px solid #dde5e1;font:600 15px/1.5 ${FONT};color:${INK}">${escapeHtml(label)}` +
        `${own.length ? `<br><span style="font-weight:400;font-size:14px">${own.map(textLink).join(" &nbsp; ")}</span>` : ""}</td></tr>`,
    )
    .join("");
  return [
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<title>${escapeHtml(subject)}</title></head>`,
    `<body style="margin:0;padding:0;background:#f2f5f3">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f3"><tr><td align="center" style="padding:24px 12px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;text-align:left">`,
    `<tr><td bgcolor="${brand.brandColor}" style="background:${brand.brandColor};border-radius:16px 16px 0 0;padding:18px 28px;font:600 16px/32px ${FONT};color:${onBrand}">${mark}${escapeHtml(brand.name)}</td></tr>`,
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 16px 16px;padding:28px">`,
    `<h1 style="margin:0 0 18px;font:700 23px/1.3 ${FONT};color:${INK}">${escapeHtml(title)}</h1>`,
    p(greeting),
    ...paragraphs.map((text) => p(text, "", ownText)),
    dateRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px">${dateRows}</table>` : "",
    factRows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px">${factRows}</table>` : "",
    hints ? p(hints, "margin:0 0 20px;padding:14px 18px;background:#f2f5f3;border-radius:10px;font-size:15px;word-break:break-word", true) : "",
    action
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td bgcolor="${brand.brandColor}" style="background:${brand.brandColor};border-radius:10px;padding:12px 22px">` +
        `<a href="${safeHref(action.href)}" style="font:600 16px/1.3 ${FONT};color:${onBrand};text-decoration:none">${escapeHtml(action.label)}</a></td></tr></table>`
      : "",
    ...links.map((l) => `<p style="margin:0 0 10px;font:600 15px/1.5 ${FONT}">${textLink(l)}</p>`),
    calendar
      ? `<p style="margin:0 0 16px;font:400 15px/1.7 ${FONT};color:${INK}"><b>${escapeHtml(calendar.title)}</b><br>${calendar.links.map(textLink).join(" &nbsp; ")}` +
        `<br><span style="font-size:14px;color:${SOFT}">${escapeHtml(calendar.note)}</span></p>`
      : "",
    note ? p(note, `margin:0;font-size:14px;color:${SOFT}`) : "",
    `</td></tr>`,
    legal.length ? `<tr><td style="padding:20px 28px 8px;font:400 12px/1.6 ${FONT};color:${SOFT};word-break:break-word">${legal.join("<br>")}</td></tr>` : "",
    `</table></td></tr></table></body></html>`,
  ].join("");
}

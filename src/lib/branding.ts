import type { Language } from "@prisma/client";
import { both } from "@/lib/texts/team";

export const FONT_STYLES = { sans: both("Modern", "Modern"), serif: both("Klassisch", "Classic"), rounded: both("Freundlich", "Friendly") } as const;
export const BUTTON_STYLES = { rounded: both("Abgerundet", "Rounded"), square: both("Eckig", "Square"), pill: both("Pille", "Pill") } as const;
export const PAGE_THEMES = { light: both("Hell", "Light"), tinted: both("Getönt", "Tinted"), dark: both("Dunkel", "Dark") } as const;

export type Branding = {
  brandColor: string;
  logoUrl: string | null;
  welcomeTitle: string | null;
  welcomeText: string | null;
  confirmationText: string | null;
  fontStyle: string;
  buttonStyle: string;
  pageTheme: string;
  /** Sprache der Buchungsseiten und Mails. null = wie im Browser des Kunden */
  language: Language | null;
  salutation: string;
};

export const FONT_FAMILY: Record<string, string> = {
  sans: "var(--font-sans)",
  serif: '"Source Serif 4 Variable", Georgia, Cambria, serif',
  rounded: '"Nunito Variable", ui-rounded, system-ui, sans-serif',
};
const RADIUS: Record<string, string> = { rounded: "0.625rem", square: "0", pill: "999px" };

const INK = "#15211c";
const DARK_SURFACE = "#18211f";
/** Mindestkontrast für Text nach WCAG AA */
const MIN_CONTRAST = 4.5;

function channels(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mischt zwei Farben (amount 0..1 = Anteil der ersten). */
export function mix(hex: string, other: string, amount: number) {
  const b = channels(other);
  return `#${channels(hex)
    .map((c, i) => Math.round(c * amount + b[i] * (1 - amount)).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Mischt die Markenfarbe mit Weiß (amount 0..1 = Anteil Markenfarbe). */
export const tint = (hex: string, amount: number) => mix(hex, "#ffffff", amount);

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Schriftfarbe auf der Markenfarbe: Weiß, bei hellen Farben Dunkel. */
export function textOn(hex: string) {
  const white = contrast(hex, "#ffffff");
  return white >= MIN_CONTRAST || white >= contrast(hex, INK) ? "#ffffff" : INK;
}

/** Markenfarbe als Schriftfarbe: so weit abdunkeln bzw. aufhellen, bis sie auf dem Hintergrund lesbar ist. */
export function readableOn(hex: string, background: string) {
  const target = luminance(background) > 0.4 ? "#000000" : "#ffffff";
  for (let share = 1; share > 0; share -= 0.05) {
    const color = mix(hex, target, share);
    if (contrast(color, background) >= MIN_CONTRAST) return color;
  }
  return target;
}

/** CSS-Variablen und Klassen für Buchungsseiten. */
export function brandingStyle(b: Pick<Branding, "brandColor" | "fontStyle" | "buttonStyle" | "pageTheme">) {
  const dark = b.pageTheme === "dark";
  const wash = dark ? mix(b.brandColor, DARK_SURFACE, 0.24) : tint(b.brandColor, 0.1);
  return {
    className: dark ? "brand-dark" : "",
    style: {
      "--brand": b.brandColor,
      "--on-brand": textOn(b.brandColor),
      "--brand-text": readableOn(b.brandColor, wash),
      "--brand-wash": wash,
      "--brand-radius": RADIUS[b.buttonStyle] ?? RADIUS.rounded,
      "--page": dark ? "#0e1513" : b.pageTheme === "tinted" ? tint(b.brandColor, 0.12) : "#f2f5f3",
      fontFamily: FONT_FAMILY[b.fontStyle] ?? FONT_FAMILY.sans,
      minHeight: "100vh",
    } as React.CSSProperties,
  };
}

import { brandingStyle, type Branding } from "@/lib/branding";

/** Rahmen für alle öffentlichen Buchungsseiten: Farben, Schrift, Hintergrund. */
export function BrandedPage({ org, children, compact }: { org: Branding & { name: string }; children: React.ReactNode; compact?: boolean }) {
  const { className, style } = brandingStyle(org);
  return (
    <main className={`branded ${className}`} style={compact ? { ...style, minHeight: 0 } : style}>
      <div className={compact ? "px-3 py-3" : "mx-auto max-w-5xl px-3 py-4 sm:px-6 sm:py-12"}>{children}</div>
    </main>
  );
}

/** Logo und Name der Organisation; ohne Logo steht dort der Anfangsbuchstabe. */
export function OrgMark({ name, logoUrl, inverted }: { name: string; logoUrl: string | null; inverted?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      {logoUrl ? (
        <img src={logoUrl} alt="" width={36} height={36} className="h-9 w-9 rounded-full bg-white object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className="grid h-9 w-9 place-items-center rounded-full text-sm font-bold"
          style={inverted ? { backgroundColor: "var(--on-brand)", color: "var(--brand)" } : { backgroundColor: "var(--brand)", color: "var(--on-brand)" }}
        >
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
      <span className="font-semibold">{name}</span>
    </span>
  );
}

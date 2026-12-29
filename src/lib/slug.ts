/** Kürzel für Adressen, z.B. „Erstgespräch Köln“ → „erstgespraech-koeln“ */
export function slugify(input: string, fallback = "team"): string {
  return (
    input
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || fallback
  );
}

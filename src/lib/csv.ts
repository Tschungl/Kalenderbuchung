/** Tabellen als CSV, wie Excel, Numbers und LibreOffice sie in deutscher Einstellung direkt öffnen */

/** Damit Excel die Umlaute erkennt */
export const CSV_START = "\uFEFF";

/** Damit begonnene Werte würde eine Tabellenkalkulation als Formel ausführen. Sie können von Kunden kommen. */
const FORMULA = /^\s*[=+\-@＝＋－＠]/;

function csvCell(value: string | null | undefined): string {
  const text = value ?? "";
  return `"${(FORMULA.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

export const csvRow = (values: (string | null | undefined)[]) => `${values.map(csvCell).join(";")}\r\n`;

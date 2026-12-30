import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Wo Texte für Kunden stehen oder eine eigene Fassung je Sprache haben, dazu Meldungen, die nur im Protokoll des Servers landen */
const NOT_FOR_TEAM = /\.test\.|^test\/|^lib\/(texts|negotiation|security)\/|^app\/(\[org\]|embed|site|api)\/|^app\/(error|not-found|layout)\.tsx$|^components\/booking\//;
const FILES = readdirSync("src", { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/")).filter((file) => /\.tsx?$/.test(file) && !NOT_FOR_TEAM.test(file));

const GERMAN = /[äöüßÄÖÜ„]|\b(und|oder|nicht|kein|keine|wird|werden|dein|deine|deinen|noch|schon|bitte|Uhr|Termin|Termine|Kunde|Kunden|Buchung|Buchungen|Speichern|Löschen|Abbrechen)\b/;
/** Namen, eine Fehlerkennung und Beispiele, die der Sprache der Kunden folgen */
const FINE = new Set(["Baden-Württemberg", "ungültig", "Termin buchen", "Erstgespräch", "Wählen Sie ein passendes Gespräch. Wir freuen uns auf Sie!", "Such dir ein passendes Gespräch aus. Wir freuen uns auf dich!", "Vielen Dank! Bitte halte deine Unterlagen bereit."]);

type Found = { where: string; text: string };

/** Alle Texte: die englischen Hälften von `t(…)` und `both(…)` und das, was ganz ohne Übersetzung dasteht */
function read() {
  const english: Found[] = [];
  const loose: Found[] = [];
  for (const file of FILES) {
    const source = ts.createSourceFile(file, readFileSync(`src/${file}`, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found = (node: ts.Node, text: string) => ({ where: `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, text: text.trim() });
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && /^(t|both|pageTitle|openPageTitle|said)$/.test(node.expression.getText()) || (ts.isNewExpression(node) && node.expression.getText() === "UserError")) {
        const second = node.arguments?.[1];
        if (second && (ts.isStringLiteralLike(second) || ts.isTemplateExpression(second))) {
          // Was in ${…} steht, ist ein Wert und kein Text
          english.push(found(second, ts.isTemplateExpression(second) ? [second.head.text, ...second.templateSpans.map((s) => s.literal.text)].join("…") : second.text));
        }
        return;
      }
      if (ts.isImportDeclaration(node) || (ts.isNewExpression(node) && /Error$/.test(node.expression.getText())) || (ts.isCallExpression(node) && /^console\./.test(node.expression.getText()))) return;
      if (ts.isJsxText(node) || (/^(app|components)\//.test(file) && (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)))) {
        if (GERMAN.test(node.text)) loose.push(found(node, node.text));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { english, loose };
}

describe("Texte für das Team", () => {
  const { english, loose } = read();

  it("stehen überall auf Deutsch und Englisch", () => {
    expect(english.length).toBeGreaterThan(1500);
    expect(loose.filter(({ text }) => !FINE.has(text))).toEqual([]);
  });

  it("haben eine Übersetzung, die Englisch ist", () => {
    expect(english.filter(({ text }) => GERMAN.test(text) && !FINE.has(text))).toEqual([]);
  });
});

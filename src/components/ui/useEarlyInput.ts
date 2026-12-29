import { useEffect, useRef } from "react";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Übernimmt, was jemand schon angeklickt oder eingetippt hat, bevor die Skripte der Seite geladen waren.
 * React lässt solche Eingaben stehen, erfährt aber nichts davon und würde sie beim nächsten Zeichnen
 * durch den alten Stand ersetzen. Der Rückgabewert gehört als `ref` an das Element um die Felder.
 */
export function useEarlyInput<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => ref.current?.querySelectorAll<Field>("input, select, textarea").forEach(replay), []);
  return ref;
}

/** Spielt die Eingabe noch einmal ab: erst der alte Stand, dann der neue. Ohne den Zwischenschritt sähe React keine Änderung. */
function replay(field: Field) {
  if (field instanceof HTMLSelectElement) {
    const before = [...field.options].find((o) => o.defaultSelected);
    if (before && !before.selected) field.dispatchEvent(new Event("change", { bubbles: true }));
  } else if (field.type === "file") {
    if ((field as HTMLInputElement).files?.length) field.dispatchEvent(new Event("change", { bubbles: true }));
  } else if (field.type === "checkbox" || field.type === "radio") {
    const box = field as HTMLInputElement;
    if (box.checked === box.defaultChecked || (box.type === "radio" && !box.checked)) return;
    const before = box.type === "radio" ? [...document.getElementsByName(box.name)].find((r) => (r as HTMLInputElement).form === box.form && (r as HTMLInputElement).defaultChecked) : box;
    before?.click();
    box.click();
  } else if (field.value !== field.defaultValue) {
    const { value, selectionStart, selectionEnd } = field;
    for (const text of [field.defaultValue, value]) {
      // Direkt am Element gesetzt, würde React den Wert für seinen eigenen halten
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (selectionStart !== null && field === document.activeElement) field.setSelectionRange(selectionStart, selectionEnd);
  }
}

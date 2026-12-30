import { FormMessage } from "./ActionForm";

/** Leiste mit dem Speichern-Knopf, bleibt bei langen Formularen am unteren Rand stehen (auf dem Handy über dem Menü). */
export function SaveBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="save-bar sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-line bg-ground px-4 py-3 max-lg:bottom-[calc(3.8125rem+env(safe-area-inset-bottom))] sm:-mx-8 sm:px-8">
      {children}
      <FormMessage className="min-w-0 whitespace-pre-line" />
    </div>
  );
}

import { splitLinks } from "@/lib/links";

/** Mehrzeiliger Text des Gastgebers, in dem sich Internetadressen anklicken lassen */
export function LinkedText({ children, className = "" }: { children: string; className?: string }) {
  return (
    <p className={`whitespace-pre-line [overflow-wrap:anywhere] ${className}`}>
      {splitLinks(children).map((part, i) =>
        i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">{part}</a>
        ) : (
          part
        ),
      )}
    </p>
  );
}

import { Icon } from "./Icon";

/** Auswahlfeld im Stil der App. `className` gilt für den Rahmen, z.B. die Breite. */
export function Select({ className = "", children, ...select }: React.ComponentProps<"select">) {
  return (
    <span className={`relative block ${className}`}>
      <select {...select} className="input select">{children}</select>
      <Icon name="down" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
    </span>
  );
}

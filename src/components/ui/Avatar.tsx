/** Kreis mit Initialen */
export function Avatar({ name, className = "h-8 w-8 text-xs" }: { name: string; className?: string }) {
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-accent-wash font-bold text-accent-text ${className}`}>
      {initials}
    </span>
  );
}

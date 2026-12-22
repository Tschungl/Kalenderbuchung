/** Bildmarke: Kalenderblatt mit einem vergebenen Feld */
export function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="2" y="4" width="28" height="26" rx="7" fill="var(--color-accent)" />
      <path d="M10 2v5M22 2v5" stroke="var(--color-ink)" strokeWidth="2.5" strokeLinecap="round" />
      <g fill="var(--color-on-accent)" opacity="0.4">
        <rect x="7.5" y="12" width="4.5" height="4.5" rx="1.3" />
        <rect x="13.75" y="12" width="4.5" height="4.5" rx="1.3" />
        <rect x="20" y="12" width="4.5" height="4.5" rx="1.3" />
        <rect x="7.5" y="19.5" width="4.5" height="4.5" rx="1.3" />
      </g>
      <rect x="13.75" y="18.5" width="10.75" height="6.5" rx="2" fill="var(--color-sun)" />
    </svg>
  );
}

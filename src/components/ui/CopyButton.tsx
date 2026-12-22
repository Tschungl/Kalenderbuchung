"use client";

import { useState } from "react";
import { Icon } from "./Icon";

export function CopyButton({ value, label, className = "btn-secondary btn-sm" }: { value: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt(label, value);
        }
      }}
    >
      <Icon name={copied ? "check" : "link"} className="h-4 w-4" />
      <span aria-live="polite">{copied ? "Kopiert" : label}</span>
    </button>
  );
}

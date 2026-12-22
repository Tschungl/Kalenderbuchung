import { Icon } from "@/components/ui/Icon";

export function BackButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="-ml-1 mb-4 inline-flex items-center gap-1 text-sm font-medium text-soft hover:text-ink" onClick={onClick}>
      <Icon name="left" className="h-4 w-4" />
      {children}
    </button>
  );
}

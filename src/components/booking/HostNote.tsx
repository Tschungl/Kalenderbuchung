import { LinkedText } from "@/components/ui/LinkedText";

/** Hinweise des Gastgebers zu einem gebuchten Termin */
export const HostNote = ({ children }: { children: string }) => <LinkedText className="rounded-xl bg-raised p-4 text-[0.9375rem]">{children}</LinkedText>;

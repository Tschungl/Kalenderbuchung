"use client";

import { Select } from "./Select";

/** Auswahlfeld, das sein Formular beim Auswählen sofort abschickt */
export function AutoSelect(props: React.ComponentProps<typeof Select>) {
  return <Select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef } from "react";
import { useT } from "@/components/TeamLanguage";
import type { ActionState } from "@/lib/formAction";
import { Icon } from "./Icon";
import { useEarlyInput } from "./useEarlyInput";

type Context = { pending: boolean; state: ActionState };
const FormContext = createContext<Context>({ pending: false, state: null });

/** Formular mit Server-Aktion: Eingaben bleiben bei Fehlern stehen, das Ergebnis erscheint am Formular. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
  onSuccess,
  hideMessage,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  onSuccess?: () => void;
  /** Meldung selbst mit <FormMessage> platzieren */
  hideMessage?: boolean;
}) {
  const { lang } = useT();
  const [state, dispatch, pending] = useActionState(action, null);
  const ref = useEarlyInput<HTMLFormElement>();
  const succeeded = useRef(onSuccess);
  useEffect(() => {
    succeeded.current = onSuccess;
  });
  useEffect(() => {
    if (!state?.ok) return;
    if (resetOnSuccess) ref.current?.reset();
    succeeded.current?.();
  }, [state, resetOnSuccess, ref]);

  return (
    <FormContext.Provider value={{ pending, state }}>
      <form
        ref={ref}
        className={className}
        action={dispatch}
        onSubmit={(e) => {
          // React setzt Formulare nach einer Aktion zurück, auch nach Fehlern. Deshalb selbst abschicken.
          e.preventDefault();
          if (pending) return;
          const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          startTransition(() => dispatch(data));
        }}
      >
        {/* In welcher Sprache die Meldung kommt, siehe formAction */}
        <input type="hidden" name="lang" value={lang} />
        {children}
        {!hideMessage && <FormMessage />}
      </form>
    </FormContext.Provider>
  );
}

export function FormMessage({ className = "basis-full" }: { className?: string }) {
  const { state, pending } = useContext(FormContext);
  if (!state || pending) return null;
  return (
    <p
      key={state.at}
      role={state.ok ? "status" : "alert"}
      className={`step-in flex items-start gap-1.5 text-sm font-medium ${className} ${state.ok ? "text-good" : "text-bad"}`}
    >
      {state.ok && <Icon name="check" className="h-5 w-5" />}
      {state.message}
    </p>
  );
}

export function SubmitButton({ children, busy, className = "btn", disabled, ...button }: { busy?: string } & React.ComponentProps<"button">) {
  const { pending } = useContext(FormContext);
  return (
    <button {...button} className={className} disabled={pending || disabled} aria-busy={pending}>
      {pending && busy ? busy : children}
    </button>
  );
}

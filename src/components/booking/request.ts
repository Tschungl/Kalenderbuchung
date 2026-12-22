export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/** POST mit JSON; Netzfehler werden wie Serverfehler als Text zurückgegeben. */
export async function postJson<T>(url: string, body: unknown, fallback: string): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, data } : { ok: false, status: res.status, error: data.error ?? fallback };
  } catch {
    return { ok: false, status: 0, error: "Keine Verbindung. Bitte Internetverbindung prüfen und erneut versuchen." };
  }
}

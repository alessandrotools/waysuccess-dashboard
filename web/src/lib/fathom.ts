import { supabase } from "./supabase";

/** Llama a una función y devuelve el mensaje de error que ella manda (no el genérico de supabase-js). */
export async function llamar<T = unknown>(fn: string, body: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (!error) return { data: data as T, error: null };
  const r = (error as { context?: unknown }).context;
  const j = r instanceof Response ? await r.json().catch(() => null) : null;
  return { data: null, error: (j as { error?: string } | null)?.error ?? "No se pudo conectar. Revisa tu internet y prueba de nuevo." };
}

export const fathom = <T = unknown>(body: Record<string, unknown>) => llamar<T>("fathom-llamadas", body);

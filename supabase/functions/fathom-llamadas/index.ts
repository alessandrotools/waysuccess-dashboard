// 29-12-2026 (Agustín): todos los closers graban con Fathom y las llamadas se ven en el dashboard (Comercial → Grabaciones).
//
// 1) Webhook de Fathom: al terminar una llamada llegan el enlace del video y la transcripción. Se verifica la firma con el
//    secreto de cada closer, se ubica al lead y su cita, y se guarda en fathom_calls.
//    Si no es una llamada con un lead (algo personal o interno), se guarda solo que existió: sin texto, invitados ni enlace.
// 2) {accion:"info", token} y {accion:"conectar", token, api_key}: la página donde cada closer conecta su cuenta.
//    La clave de API se usa una vez para crear el webhook y NO se guarda.
//
// No escribe en GHL, no usa IA y no manda mensajes: de cargar el CRM con lo que se dijo se encarga llamada-auto (02-01-2027).
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FATHOM = "https://api.fathom.ai/external/v1";
const PROPIO = /@alessandrows\.com$|@waysuccess\./i;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: CORS });

async function firmaValida(secret: string, contenido: string, header: string) {
  const raw = Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const s of header.split(" ")) {
    try {
      const firma = Uint8Array.from(atob(s.split(",")[1] ?? ""), (c) => c.charCodeAt(0));
      if (await crypto.subtle.verify("HMAC", key, firma, new TextEncoder().encode(contenido))) return true;
    } catch { /* firma con otro formato */ }
  }
  return false;
}

async function webhook(req: Request) {
  const body = await req.text();
  const id = req.headers.get("webhook-id") ?? "", ts = req.headers.get("webhook-timestamp") ?? "", firma = req.headers.get("webhook-signature") ?? "";
  if (!id || !(Math.abs(Date.now() / 1000 - Number(ts)) <= 300)) return json({ error: "firma inválida" }, 401);
  const { data: hooks, error: eh } = await sb.from("fathom_webhooks").select("persona, secret");
  if (eh) return json({ error: "base no disponible" }, 500); // con un 5xx Fathom puede reintentar
  let persona: string | null = null;
  for (const h of hooks ?? []) if (await firmaValida(h.secret, `${id}.${ts}.${body}`, firma)) { persona = h.persona; break; }
  if (!persona) return json({ error: "firma inválida" }, 401);

  const r = await guardar(JSON.parse(body), persona);
  return "error" in r ? json({ error: r.error }, 500) : json({ ok: true });
}

// deno-lint-ignore no-explicit-any
async function guardar(m: any, persona: string): Promise<{ lead: boolean } | { error: string }> {
  const inicio = m.recording_start_time ?? m.scheduled_start_time ?? m.created_at;
  // Con un Gmail personal Fathom puede marcar a todos como externos: se saca al propio closer y a los correos de la empresa.
  const yo = String(m.recorded_by?.email ?? "").toLowerCase();
  const emails = (m.calendar_invitees ?? []).map((i: { email?: string }) => String(i.email ?? "").trim().toLowerCase()).filter((e: string) => e && e !== yo && !PROPIO.test(e));
  const { data: lead, error: el } = await sb.rpc("fathom_ubicar", { p_persona: persona, p_inicio: m.scheduled_start_time ?? inicio, p_emails: emails });
  if (el) return { error: "no se pudo ubicar al lead" };
  const es = !!lead?.contact_id;
  const { error } = await sb.from("fathom_calls").upsert({
    id: String(m.recording_id ?? m.url), persona, inicio, fin: m.recording_end_time ?? null,
    titulo: es ? (m.meeting_title ?? m.title ?? null) : null,
    share_url: es ? (m.share_url ?? m.url ?? null) : null,
    invitados: es ? (m.calendar_invitees ?? []) : null,
    transcript: es ? (m.transcript ?? null) : null,
    resumen: es ? (m.default_summary?.markdown_formatted ?? null) : null,
    contact_id: lead?.contact_id ?? null, cita_id: lead?.cita_id ?? null, lead_nombre: lead?.nombre ?? null,
    estado: es ? "guardada" : "sin_lead", error: null,
  });
  if (error) return { error: "no se pudo guardar" };
  return { lead: es };
}

// Al conectar, con la clave todavía en la mano, se traen las grabaciones de los últimos 14 días (02-01-2027). Sirve de prueba:
// si no hay ninguna, el closer se entera en el momento de que su Fathom no está grabando.
async function recientes(key: string, persona: string) {
  const { data: yo } = await sb.from("dashboard_members").select("email").eq("closer_name", persona).maybeSingle();
  // deno-lint-ignore no-explicit-any
  const todas: any[] = [];
  let cursor = "";
  for (let i = 0; i < 6; i++) {
    const q = new URLSearchParams({ created_after: new Date(Date.now() - 14 * 864e5).toISOString(), include_transcript: "true", include_summary: "true", ...(cursor ? { cursor } : {}) });
    const r = await fetch(`${FATHOM}/meetings?${q}`, { headers: { "X-Api-Key": key } });
    if (!r.ok) { console.error("meetings", r.status); return null; }
    const j = await r.json();
    todas.push(...(j.items ?? []));
    cursor = j.next_cursor ?? "";
    if (!cursor) break;
  }
  // En una cuenta de equipo la lista puede traer grabaciones de otros: se dejan solo las suyas.
  const de = (m: { recorded_by?: { email?: string } }) => String(m.recorded_by?.email ?? "").toLowerCase();
  const mias = new Set(todas.map(de)).size > 1 ? todas.filter((m) => de(m) === String(yo?.email ?? "").toLowerCase()) : todas;
  let leads = 0;
  for (const m of mias) { const r = await guardar(m, persona); if ("lead" in r && r.lead) leads++; }
  return { grabaciones: mias.length, leads };
}

async function conexion(token: unknown) {
  if (typeof token !== "string" || token.length < 40) return null;
  const { data } = await sb.from("fathom_conexiones").select("persona, vence_at, usado_at, webhook_id").eq("token", token).maybeSingle();
  return data;
}

async function conectar(token: unknown, clave: unknown) {
  const c = await conexion(token);
  if (!c || c.usado_at || Date.parse(c.vence_at) < Date.now()) return json({ error: "Este enlace ya se usó o venció. Pídele uno nuevo a Agustín." }, 400);
  const key = String(clave ?? "").trim();
  if (key.length < 10 || key.length > 500 || /\s/.test(key)) return json({ error: "La clave no parece completa. Cópiala de nuevo desde Fathom." }, 400);
  const r = await fetch(`${FATHOM}/webhooks`, {
    method: "POST", headers: { "X-Api-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ destination_url: `${URL_SB}/functions/v1/fathom-llamadas`, triggered_for: ["my_recordings"], include_transcript: true, include_summary: true, include_action_items: false, include_crm_matches: false }),
  });
  const j = await r.json().catch(() => null);
  if (r.status === 401 || r.status === 403) return json({ error: "Fathom no aceptó la clave. Genera una nueva y pégala completa." }, 400);
  if (!r.ok || !j?.secret || !j?.id) return json({ error: `Fathom respondió con un error (${r.status}). Prueba de nuevo en unos minutos.` }, 400);
  const { error: e1 } = await sb.from("fathom_webhooks").upsert({ id: String(j.id), persona: c.persona, secret: j.secret });
  if (e1) return json({ error: "No se pudo guardar la conexión. Prueba de nuevo." }, 500);
  const ahora = new Date().toISOString();
  await sb.from("fathom_conexiones").update({ usado_at: ahora, conectado_at: ahora, webhook_id: String(j.id), updated_at: ahora }).eq("token", token as string);
  // Si ya tenía una conexión anterior en la misma cuenta, se borra para que no lleguen repetidas.
  if (c.webhook_id && c.webhook_id !== String(j.id)) await fetch(`${FATHOM}/webhooks/${c.webhook_id}`, { method: "DELETE", headers: { "X-Api-Key": key } }).catch(() => null);
  return json({ ok: true, persona: c.persona, recientes: await recientes(key, c.persona).catch((e) => { console.error(String(e).slice(0, 200)); return null; }) });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "método no permitido" }, 405);
  try {
    if (req.headers.get("webhook-signature")) return await webhook(req);
    const b = await req.json().catch(() => ({}));
    if (b.accion === "conectar") return await conectar(b.token, b.api_key);
    if (b.accion === "info") {
      const c = await conexion(b.token);
      if (!c) return json({ error: "Este enlace no es válido. Pídele uno nuevo a Agustín." }, 404);
      return json({ persona: c.persona, usado: !!c.usado_at, vencido: Date.parse(c.vence_at) < Date.now() });
    }
    return json({ error: "acción desconocida" }, 400);
  } catch (e) {
    console.error(String(e).slice(0, 300));
    return json({ error: "Error interno. Prueba de nuevo." }, 500);
  }
});

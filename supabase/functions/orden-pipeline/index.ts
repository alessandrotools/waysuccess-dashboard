// 02-01-2027 (Agustín): ordena solo el pipeline de venta. Las reglas están en orden_pipeline_candidatos() (supabase/sql/2027-01-02_orden_pipeline_motor.sql).
// Antes de mover lee la oportunidad y la cita en GHL: si algo cambió, no toca nada. Solo cambia la etapa, nunca el estado ni los campos. No manda mensajes.
// No pasa a nadie a «Intento de Triaje» ni «Llamada Confirmada»: eso lo hace Laura y es lo que mide la contactabilidad.
// Cron cada minuto. Body: { dry:true } muestra sin escribir; { todo:true } sin el límite de 3 días para las reagendas; { limite:n }. Protegida con x-sync-key.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const H = { Authorization: `Bearer ${Deno.env.get("GHL_PIT_TOKEN")!}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" };
const API = "https://services.leadconnectorhq.com", PIPE = "kW8pBFCaVVZJ1pw9okvh";

async function ghl(method: string, path: string, body?: unknown, tries = 2): Promise<any> {
  const r = await fetch(API + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 429 && tries > 0) { await new Promise((k) => setTimeout(k, 3000)); return ghl(method, path, body, tries - 1); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`GHL ${r.status} ${method} ${path.slice(0, 50)}: ${j?.message ?? ""}`);
  return j;
}
const nombres = async () => new Map<string, string>(((await sb.from("ghl_etapas").select("stage_id, nombre")).data ?? []).map((e: any) => [e.stage_id, e.nombre]));
async function guardar(o: any, et: Map<string, string>) {
  const { error } = await sb.from("ghl_opportunities").update({
    stage_id: o.pipelineStageId, stage_name: et.get(o.pipelineStageId) ?? null, status: o.status, updated_at: o.updatedAt,
    last_stage_change_at: o.lastStageChangeAt ?? null, last_status_change_at: o.lastStatusChangeAt ?? null, synced_at: new Date().toISOString(),
  }).eq("id", o.id);
  if (error) throw new Error(error.message);
}

async function mover(c: any, et: Map<string, string>) {
  const o = (await ghl("GET", `/opportunities/${c.opp_id}`)).opportunity;
  if (!o || o.status !== "open" || o.pipelineId !== PIPE || o.pipelineStageId !== c.de_id) {
    if (o) await guardar(o, et);
    return { ok: false, detalle: "cambió en GHL: no se toca" };
  }
  const b = await ghl("GET", `/calendars/events/appointments/${c.appt_id}`), a = b.appointment ?? b.event ?? b, st = a?.appointmentStatus ?? a?.appoinmentStatus;
  if (c.motivo === "reagenda") {
    if (st !== "confirmed" || a.deleted) return { ok: false, detalle: "la cita ya no está confirmada" };
    if (a.createdBy?.source !== "booking_widget") return { ok: false, detalle: `no: la agendó el equipo (${a.createdBy?.source ?? "?"})` };
  } else {
    if (!["cancelled", "invalid"].includes(st)) return { ok: false, detalle: `la cita está ${st}` };
    // Una hora de margen: cancelar y volver a agendar enseguida no lo manda a «Canceladas»
    if (c.motivo === "cancelada" && Date.now() - Date.parse(a.dateUpdated) < 36e5) return { espera: true };
  }
  await ghl("PUT", `/opportunities/${c.opp_id}`, { pipelineId: PIPE, pipelineStageId: c.a_id });
  const d = (await ghl("GET", `/opportunities/${c.opp_id}`)).opportunity;
  await guardar(d, et);
  return d.pipelineStageId === c.a_id && d.status === "open" ? { ok: true, detalle: null } : { ok: false, detalle: `quedó en ${et.get(d.pipelineStageId)} / ${d.status}` };
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const b = await req.json().catch(() => ({}));
  const { data, error } = await sb.rpc("orden_pipeline_candidatos", { p_todo: !!b.todo, p_limite: Math.min(Number(b.limite ?? 20), 100) });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (b.dry) return Response.json({ dry: true, candidatos: data });
  const et = await nombres(), cola = [...(data ?? [])], res: Record<string, number> = {}, fallos: string[] = [], t0 = Date.now();
  const obrero = async () => {
    for (let c = cola.shift(); c && Date.now() - t0 < 100_000; c = cola.shift()) {
      let r: any;
      try { r = await mover(c, et); } catch (e) { r = { ok: false, detalle: String(e).slice(0, 300) }; }
      if (r.espera) { res.espera = (res.espera ?? 0) + 1; continue; }
      const k = r.ok ? c.motivo : "sin_mover"; res[k] = (res[k] ?? 0) + 1;
      if (!r.ok) fallos.push(`${c.nombre}: ${r.detalle}`);
      await sb.from("orden_pipeline_log").insert({ opp_id: c.opp_id, contact_id: c.contact_id, nombre: c.nombre, motivo: c.motivo, de: c.de, a: c.a, appt_id: c.appt_id, ok: r.ok, detalle: r.detalle });
      await new Promise((k) => setTimeout(k, 250));
    }
  };
  await Promise.all([obrero(), obrero(), obrero()]);
  // Oportunidades viejas con llamada cercana: así el movimiento de Laura también se ve al minuto
  let releidas = 0;
  if (!b.todo) for (const x of (await sb.rpc("orden_pipeline_releer")).data ?? []) {
    try { const o = (await ghl("GET", `/opportunities/${x.opp_id}`)).opportunity; if (o) { await guardar(o, et); releidas++; } } catch (e) { fallos.push(String(e).slice(0, 120)); }
  }
  return Response.json({ ...res, releidas, fallos, ms: Date.now() - t0 });
});

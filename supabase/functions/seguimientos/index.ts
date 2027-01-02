// Lista de seguimiento P5 / P3 / P1 (Agustín, 02-01-2027): cada closer agrega y actualiza los suyos desde el dashboard y queda en GHL.
// {accion:"crear", nombre, telefono, email?, nivel, closer?, proximo?, nota?} · {accion:"editar", id, nivel?, proximo?}
// {accion:"hecho", id, como, proximo, nota?, nivel?}: tilde del checklist diario · {accion:"deshacer", id}: saca el tilde de hoy y vuelve a la fecha anterior
// Permisos: vista total y Laura, cualquiera; un closer, solo los suyos. No manda mensajes ni toca Reserva, Cerrado o ganadas.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const LOC = Deno.env.get("GHL_LOCATION_ID")!;
const API = "https://services.leadconnectorhq.com", PIPELINE = "kW8pBFCaVVZJ1pw9okvh";
const H = { Authorization: `Bearer ${Deno.env.get("GHL_PIT_TOKEN")}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" };
const ETAPA: Record<string, string> = { P5: "79e3ee86-9c96-4452-abd6-a5cabf4bd0fc", P3: "00c394aa-2278-431d-a964-9883ddd52b6a", P1: "08400d43-c052-4aa0-95d1-0d701c97face" };
const FIJAS: Record<string, string> = { "2f3d001a-8714-4265-ac61-83d06c0cc0d3": "Reserva", "548a9205-8a88-4870-be43-b25f02c2f71b": "Cerrado" };
const USUARIO: Record<string, string> = { Luca: "8Ik8wFHag273XhAacKpC", Ale: "0SRGEsde2BL8BjTKf6g6" };
const CF = { closer: "eDFc3YKm41aXOXf7UR8m", proximo: "cZQznvJEZOmObwid7Lgs" };
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: CORS });
class Aviso extends Error {}

// deno-lint-ignore no-explicit-any
async function ghl(method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(API + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => null);
  if (!r.ok) { console.error("GHL", r.status, method, path.split("?")[0], String(j?.message ?? "").slice(0, 200)); throw new Aviso(`GHL no guardó el cambio (${r.status}). Prueba de nuevo.`); }
  return j;
}
const fecha = (v: unknown) => { if (v == null || v === "") return null; if (!/^\d{4}-\d\d-\d\d$/.test(String(v))) throw new Aviso("La fecha no es válida."); return String(v); };
const nivelDe = (v: unknown) => { if (!ETAPA[String(v)]) throw new Aviso("Elige P5, P3 o P1."); return String(v); };

interface Yo { closer: string | null; todo: boolean }
// deno-lint-ignore no-explicit-any
async function crear(b: any, yo: Yo) {
  const nombre = String(b.nombre ?? "").trim().slice(0, 120), email = String(b.email ?? "").trim().toLowerCase(), nota = String(b.nota ?? "").trim().slice(0, 2000);
  const tel = String(b.telefono ?? "").replace(/[^\d+]/g, "");
  if (!nombre) throw new Aviso("Falta el nombre.");
  if (!/^\+\d{8,15}$/.test(tel)) throw new Aviso("Escribe el teléfono con el código de país, por ejemplo +1 305 555 0100.");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Aviso("El email no es válido.");
  const nivel = nivelDe(b.nivel), proximo = fecha(b.proximo), closer = yo.todo ? String(b.closer ?? "") : yo.closer!;
  if (!USUARIO[closer]) throw new Aviso("Elige el closer.");

  let c = (await ghl("GET", `/contacts/search/duplicate?locationId=${LOC}&number=${encodeURIComponent(tel)}`))?.contact;
  if (!c && email) c = (await ghl("GET", `/contacts/search/duplicate?locationId=${LOC}&email=${encodeURIComponent(email)}`))?.contact;
  const campos = [{ id: CF.closer, field_value: closer }, ...(proximo ? [{ id: CF.proximo, field_value: proximo }] : [])];
  let id: string, existia = false;
  if (c) {
    const os = ((await ghl("GET", `/opportunities/search?location_id=${LOC}&pipeline_id=${PIPELINE}&contact_id=${c.id}&limit=20`))?.opportunities ?? []) as { id: string; status: string; pipelineStageId: string; assignedTo?: string; updatedAt: string }[];
    if (os.some((o) => o.status === "won")) throw new Aviso("Ese teléfono ya es de un cliente.");
    const o = os.sort((a, z) => (a.status === "open" ? 0 : 1) - (z.status === "open" ? 0 : 1) || Date.parse(z.updatedAt) - Date.parse(a.updatedAt))[0];
    if (o) {
      existia = true; id = o.id;
      if (FIJAS[o.pipelineStageId]) throw new Aviso(`Ese lead ya está en ${FIJAS[o.pipelineStageId]}.`);
      const { data: s } = await sb.from("com_opps_snap").select("closer").eq("id", o.id).maybeSingle();
      if (s?.closer && s.closer !== closer && !yo.todo) throw new Aviso(`Ese lead ya lo lleva ${s.closer}.`);
      // Si ya tiene closer, se respeta: cambiar de responsable no es parte de esta lista
      await ghl("PUT", `/opportunities/${o.id}`, { pipelineStageId: ETAPA[nivel], ...(o.status === "open" ? {} : { status: "open" }), customFields: s?.closer ? campos.slice(1) : campos });
    }
  } else {
    const [firstName, ...resto] = nombre.split(/\s+/);
    c = (await ghl("POST", "/contacts/", { locationId: LOC, firstName, lastName: resto.join(" "), phone: tel, ...(email ? { email } : {}), source: "Carga manual: seguimiento" })).contact;
  }
  if (!existia) id = (await ghl("POST", "/opportunities/", { locationId: LOC, pipelineId: PIPELINE, pipelineStageId: ETAPA[nivel], contactId: c.id, name: nombre, status: "open", assignedTo: USUARIO[closer], source: "Carga manual: seguimiento", customFields: campos })).opportunity.id;
  if (nota) await ghl("POST", `/contacts/${c.id}/notes`, { body: nota });
  return { ok: true, id: id!, existia };
}

// deno-lint-ignore no-explicit-any
async function editar(b: any, yo: Yo) {
  const { data: s } = await sb.from("com_opps_snap").select("id, closer, status").eq("id", String(b.id ?? "")).maybeSingle();
  if (!s) throw new Aviso("No encuentro ese lead. Actualiza la página.");
  if (!yo.todo && s.closer !== yo.closer) throw new Aviso("Ese lead no es tuyo.");
  const o = (await ghl("GET", `/opportunities/${s.id}`)).opportunity;
  if (o.status !== "open") throw new Aviso("Esa oportunidad ya está cerrada.");
  if (b.nivel !== undefined && FIJAS[o.pipelineStageId]) throw new Aviso(`Ese lead está en ${FIJAS[o.pipelineStageId]}: cámbialo desde GHL.`);
  const body: Record<string, unknown> = {};
  if (b.nivel !== undefined) body.pipelineStageId = ETAPA[nivelDe(b.nivel)];
  if (b.proximo !== undefined) body.customFields = [{ id: CF.proximo, field_value: fecha(b.proximo) ?? "" }];
  if (!Object.keys(body).length) throw new Aviso("No hay nada para cambiar.");
  await ghl("PUT", `/opportunities/${s.id}`, body);
  return { ok: true, id: s.id };
}

const COMO: Record<string, string> = { hablamos: "Hablamos", escribi: "Le escribí", no_respondio: "No respondió" };
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
/** Un tilde del checklist: qué pasó y cuándo se lo vuelve a contactar. Queda en el dashboard, la fecha en la oportunidad y una nota en el contacto. */
// deno-lint-ignore no-explicit-any
async function hecho(b: any, yo: Yo, quien: string) {
  const { data: s } = await sb.from("com_opps_snap").select("id, contact_id, closer").eq("id", String(b.id ?? "")).maybeSingle();
  if (!s) throw new Aviso("No encuentro ese lead. Actualiza la página.");
  if (!yo.todo && s.closer !== yo.closer) throw new Aviso("Ese lead no es tuyo.");
  if (!COMO[b.como]) throw new Aviso("Marca qué pasó.");
  const nivel = b.nivel ? nivelDe(b.nivel) : null, proximo = nivel === "P1" ? null : fecha(b.proximo), nota = String(b.nota ?? "").trim().slice(0, 2000), dia = hoy();
  if (nivel !== "P1" && (!proximo || proximo <= dia)) throw new Aviso("Elige cuándo lo vuelves a contactar: de mañana en adelante.");
  const o = (await ghl("GET", `/opportunities/${s.id}`)).opportunity;
  if (o.status !== "open") throw new Aviso("Esa oportunidad ya está cerrada.");
  if (nivel && FIJAS[o.pipelineStageId]) throw new Aviso(`Ese lead está en ${FIJAS[o.pipelineStageId]}: usa «Actualizar todo».`);
  // deno-lint-ignore no-explicit-any
  const f = (o.customFields ?? []).find((x: any) => x.id === CF.proximo), crudo = f?.fieldValueDate ?? f?.fieldValueString ?? f?.fieldValue ?? null;
  const { data: previo } = await sb.from("seguimiento_toque").select("antes, etapa_antes").eq("opp_id", s.id).eq("dia", dia).maybeSingle(); // si se corrige el tilde de hoy, deshacer vuelve a lo de antes del primero
  const antes = previo ? previo.antes : crudo ? new Date(crudo).toISOString().slice(0, 10) : null;
  await ghl("PUT", `/opportunities/${s.id}`, { ...(nivel && ETAPA[nivel] !== o.pipelineStageId ? { pipelineStageId: ETAPA[nivel] } : {}), customFields: [{ id: CF.proximo, field_value: proximo ?? "" }] });
  await sb.from("seguimiento_toque").delete().eq("opp_id", s.id).eq("dia", dia);
  const { error } = await sb.from("seguimiento_toque").insert({ opp_id: s.id, contact_id: s.contact_id, closer: s.closer, dia, como: b.como, nota: nota || null, proximo, antes, etapa_antes: previo?.etapa_antes ?? o.pipelineStageId, nivel, quien });
  if (error) { console.error("toque", error.message); throw new Aviso("La fecha quedó en GHL, pero el tilde no se guardó. Prueba de nuevo."); }
  if (nota) await ghl("POST", `/contacts/${s.contact_id}/notes`, { body: `Seguimiento · ${COMO[b.como]}: ${nota}` }).catch(() => null); // la nota ya está en el dashboard
  return { ok: true, id: s.id };
}
// deno-lint-ignore no-explicit-any
async function deshacer(b: any, yo: Yo) {
  const { data: t } = await sb.from("seguimiento_toque").select("id, opp_id, closer, antes, nivel, etapa_antes").eq("opp_id", String(b.id ?? "")).eq("dia", hoy()).maybeSingle();
  if (!t) throw new Aviso("Ese lead no está marcado hoy.");
  if (!yo.todo && t.closer !== yo.closer) throw new Aviso("Ese lead no es tuyo.");
  await ghl("PUT", `/opportunities/${t.opp_id}`, { ...(t.nivel && t.etapa_antes ? { pipelineStageId: t.etapa_antes } : {}), customFields: [{ id: CF.proximo, field_value: t.antes ?? "" }] });
  await sb.from("seguimiento_toque").delete().eq("id", t.id);
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const clave = req.headers.get("x-sync-key"), b0 = clave ? await req.clone().json().catch(() => ({})) : null; // pruebas desde la base: {yo:"Luca"}
  if (clave && !(await sb.rpc("check_sync_key", { k: clave })).data) return json({ error: "forbidden" }, 403);
  const { data: u } = clave ? { data: { user: { id: null as unknown as string } } } : await sb.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!u?.user) return json({ error: "Tu sesión venció. Entra de nuevo." }, 401);
  const { data: m } = clave ? { data: { role: "closer", closer_name: b0.yo ?? null, vista_total: !b0.yo } } : await sb.from("dashboard_members").select("role, closer_name, vista_total").eq("user_id", u.user.id).maybeSingle();
  const yo: Yo = { closer: m?.closer_name ?? null, todo: !!m?.vista_total || m?.role === "finanzas" };
  if (!m || (!yo.todo && !(m.role === "closer" && yo.closer))) return json({ error: "No tienes permiso para esta lista." }, 403);
  try {
    const b = await req.json().catch(() => ({}));
    if (b.accion === "crear") return json(await crear(b, yo));
    if (b.accion === "editar") return json(await editar(b, yo));
    if (b.accion === "hecho") return json(await hecho(b, yo, u.user.id));
    if (b.accion === "deshacer") return json(await deshacer(b, yo));
    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    if (e instanceof Aviso) return json({ error: e.message }, 400);
    console.error(String(e).slice(0, 300));
    return json({ error: "No se pudo guardar. Prueba de nuevo." }, 500);
  }
});

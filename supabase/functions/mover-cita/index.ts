// Mover una llamada desde el calendario del dashboard (Agustín, 02-01-2027): el closer reagenda lo suyo sin pedírselo a nadie.
// {accion:"dia", cita_id, dia, closer?}: turnos libres de ese día y las otras llamadas · {accion:"mover", cita_id, inicio (ISO), closer?, nota?, forzar?}
// Si la llamada ya se hizo (el lead asistió), no se mueve: se crea una SEGUNDA llamada y la primera conserva su asistencia. También con toNotify:false,
// para que no corran las automatizaciones de cita nueva (confirmación, aviso de agenda y evento a Meta).
// Un closer mueve solo sus llamadas y no cambia de responsable; vista total y Laura, cualquiera y también de closer.
// Al lead NO le llega ningún aviso ni recordatorio de la hora nueva (toNotify:false; GHL no reinscribe al editar): la pantalla da el mensaje para mandarle.
// GHL borra a los invitados agregados a mano en Google. Con x-sync-key: {como:"Luca"} actúa como ese closer y {simular:true} no escribe.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const LOC = Deno.env.get("GHL_LOCATION_ID")!;
const API = "https://services.leadconnectorhq.com", PIPELINE = "kW8pBFCaVVZJ1pw9okvh", TZ = "America/Santiago", HORA = 3600_000;
const H = { Authorization: `Bearer ${Deno.env.get("GHL_PIT_TOKEN")}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" };
const USUARIO: Record<string, string> = { Luca: "8Ik8wFHag273XhAacKpC", Ale: "0SRGEsde2BL8BjTKf6g6", "Agustín": "1Mn4F9kfqXUP7Y9tJ4pm" };
const NUEVA = "ec4d462e-1cef-4e90-8e92-2283351a34aa", VUELVEN = ["0b87b0fc-d736-4829-80d0-09a9ae8c4f0f", "34d84cc2-1d35-4345-a31f-7534c453e7e2"]; // No Show y Por reagendar
const CF_CLOSER = "eDFc3YKm41aXOXf7UR8m";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: CORS });
class Aviso extends Error {}
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
interface Yo { id: string | null; closer: string | null; todo: boolean; simular?: boolean }

async function ghl(method: string, path: string, body?: unknown, intentos = 3): Promise<Obj> {
  const r = await fetch(API + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
  if (r.status === 429 && intentos > 0) { await new Promise((z) => setTimeout(z, 1500)); return ghl(method, path, body, intentos - 1); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { console.error("GHL", r.status, method, path.split("?")[0], String(j?.message ?? "").slice(0, 300)); throw new Aviso(`GHL no respondió bien (${r.status}). Prueba de nuevo.`); }
  return j;
}
const ms = (x: string) => Date.parse(x), diaDe = (x: number | string) => new Date(x).toLocaleDateString("en-CA", { timeZone: TZ });
const hora = (x: number | string) => new Date(x).toLocaleTimeString("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

async function cargar(b: Obj, yo: Yo) {
  const { data: c } = await sb.from("ghl_appointments").select("id, contact_id, calendar_id, start_time, assigned_user_id, deleted, status").eq("id", String(b.cita_id ?? "")).maybeSingle();
  if (!c || c.deleted) throw new Aviso("No encuentro esa llamada. Actualiza la página.");
  const { data: actual } = await sb.rpc("cita_de_closer", { p_cita: c.id });
  if (!yo.todo && actual !== yo.closer) throw new Aviso("Esa llamada no es tuya.");
  const closer = yo.todo && b.closer ? String(b.closer) : String(actual ?? "");
  if (!USUARIO[closer]) throw new Aviso("Elige con quién queda la llamada.");
  return { c, actual, closer, usuario: USUARIO[closer] };
}
/** Las demás llamadas vivas de ese closer entre dos momentos, leídas de GHL ahora mismo */
async function otras(usuario: string, a: number, z: number, menos: string) {
  const r = await ghl("GET", `/calendars/events?locationId=${LOC}&userId=${usuario}&startTime=${a}&endTime=${z}`);
  return ((r.events ?? []) as Obj[]).filter((e) => e.id !== menos && !["cancelled", "invalid", "noshow"].includes(e.appointmentStatus ?? "") && !e.deleted)
    .map((e) => ({ inicio: ms(e.startTime), fin: ms(e.endTime), nombre: String(e.title ?? "").split("|").pop()!.trim() || "Otra llamada" })).sort((x, y) => x.inicio - y.inicio);
}

async function dia(b: Obj, yo: Yo) {
  const { c, usuario, closer } = await cargar(b, yo);
  if (!/^\d{4}-\d\d-\d\d$/.test(String(b.dia))) throw new Aviso("Elige el día.");
  const medio = Date.parse(`${b.dia}T15:00:00Z`), a = medio - 18 * HORA, z = medio + 20 * HORA; // cubre el día de Chile con margen
  const [s, ocup] = await Promise.all([ghl("GET", `/calendars/${c.calendar_id}/free-slots?startDate=${a}&endDate=${z}&userId=${usuario}&timezone=${TZ}`), otras(usuario, a, z, c.id)]);
  const libres = Object.values(s).flatMap((d) => (d?.slots ?? []) as string[]).filter((x) => diaDe(x) === b.dia && ms(x) > Date.now()).filter((x) => !ocup.some((o) => ms(x) < o.fin && o.inicio < ms(x) + HORA));
  return { closer, libres: [...new Set(libres.map((x) => hora(x)))].sort(), llamadas: ocup.filter((o) => diaDe(o.inicio) === b.dia).map((o) => ({ hora: hora(o.inicio), nombre: o.nombre })) };
}

async function mover(b: Obj, yo: Yo) {
  const { c, actual, closer, usuario } = await cargar(b, yo);
  const ini = Date.parse(String(b.inicio));
  if (isNaN(ini)) throw new Aviso("Elige el día y la hora.");
  if (ini < Date.now() - 5 * 60_000) throw new Aviso("Esa hora ya pasó.");
  if (ini > Date.now() + 90 * 24 * HORA) throw new Aviso("Elige una fecha dentro de los próximos 3 meses.");
  if (ini === ms(c.start_time) && closer === actual) throw new Aviso("La llamada ya está en ese horario.");
  const { data: k } = await sb.from("com_llamada_carga").select("*").eq("cita_id", c.id).maybeSingle();
  const nota = String(b.nota ?? "").trim().slice(0, 1000), segunda = ms(c.start_time) < Date.now() && (k?.vino === "asistio" || b.segunda === true);
  const choque = (await otras(usuario, ini - 4 * HORA, ini + 4 * HORA, c.id)).find((o) => ini < o.fin && o.inicio < ini + HORA);
  if (choque && !b.forzar) return { choca: `${closer} ya tiene a ${choque.nombre} a las ${hora(choque.inicio)}.` };
  const body: Obj = { calendarId: c.calendar_id, startTime: new Date(ini).toISOString(), endTime: new Date(ini + HORA).toISOString(), assignedUserId: usuario, appointmentStatus: "confirmed", ignoreFreeSlotValidation: true, ignoreDateRange: true, toNotify: false };
  let id = c.id as string;
  if (segunda) {
    const { data: p } = await sb.from("ghl_contacts").select("full_name").eq("id", c.contact_id).maybeSingle();
    Object.assign(body, { locationId: LOC, contactId: c.contact_id, title: `Segunda llamada | ${p?.full_name || "Lead"}` });
  }
  if (yo.simular) return { simulado: true, segunda, body };
  if (segunda) {
    id = (await ghl("POST", "/calendars/events/appointments", body)).id;
    if (!id) throw new Aviso("GHL no confirmó la llamada nueva. Revisa el calendario antes de repetir.");
    // El reparto automático mira las citas nuevas: esta ya tiene closer elegido
    await sb.from("asignaciones_closer").upsert({ appt_id: id, contact_id: c.contact_id, inicio: body.startTime, tipo: "segunda", de_user: closer, a_user: closer, accion: "queda", detalle: { nota: "segunda llamada desde el dashboard" }, at: new Date().toISOString() });
  } else await ghl("PUT", `/calendars/events/appointments/${id}`, body);
  // La cita ya se movió: lo que sigue no puede hacer creer que falló
  let meet: string | null = null;
  try {
    const q = (await ghl("GET", `/calendars/events/appointments/${id}`)).appointment ?? {};
    meet = /^https:\/\/meet\.google\.com\//.test(q.address ?? "") ? q.address : null;
    if (segunda) await sb.from("ghl_appointments").upsert({ id, contact_id: c.contact_id, calendar_id: c.calendar_id, status: "confirmed", start_time: body.startTime, date_added: q.dateAdded ?? new Date().toISOString(), assigned_user_id: usuario, deleted: false, meet, synced_at: new Date().toISOString() });
    else await sb.from("ghl_appointments").update({ start_time: new Date(ini).toISOString(), assigned_user_id: usuario, status: "confirmed", meet }).eq("id", id);
    if (nota) {
      await sb.from("cita_nota").upsert({ cita_id: id, nota, at: new Date().toISOString(), quien: yo.id });
      await ghl("POST", `/contacts/${c.contact_id}/notes`, { body: `Para la llamada del ${new Date(ini).toLocaleString("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}: ${nota}` });
    }
    if (k && !segunda) await sb.from("com_llamada_carga").delete().eq("cita_id", c.id); // «No vino» o «Reprogramó» eran de la hora anterior; queda en cita_movida
    await sb.from("cita_movida").insert({ cita_id: id, contact_id: c.contact_id, de: c.start_time, a: new Date(ini).toISOString(), closer_de: actual, closer_a: closer, carga_anterior: k ?? null, quien: yo.id });
    const os = ((await ghl("GET", `/opportunities/search?location_id=${LOC}&pipeline_id=${PIPELINE}&contact_id=${c.contact_id}&limit=10`)).opportunities ?? []) as Obj[];
    for (const o of os.filter((x) => x.status === "open")) {
      const put: Obj = {};
      if (VUELVEN.includes(o.pipelineStageId)) put.pipelineStageId = NUEVA; // quien vuelve a tener llamada va a Nueva Oportunidad (Agustín, 02-01)
      if (closer !== actual) { put.assignedTo = usuario; put.customFields = [{ id: CF_CLOSER, field_value: closer }]; }
      if (Object.keys(put).length) await ghl("PUT", `/opportunities/${o.id}`, put);
    }
  } catch (e) { console.error("después de mover", String(e).slice(0, 300)); }
  return { ok: true, inicio: new Date(ini).toISOString(), closer, meet, segunda, cita_id: id };
}

/** Nota para la próxima llamada: se ve en la tarjeta del calendario y queda en el contacto de GHL */
async function notar(b: Obj, yo: Yo) {
  const { data: c } = await sb.from("ghl_appointments").select("id, contact_id, start_time").eq("id", String(b.cita_id ?? "")).maybeSingle();
  if (!c) throw new Aviso("No encuentro esa llamada. Actualiza la página.");
  if (!yo.todo && (await sb.rpc("cita_de_closer", { p_cita: c.id })).data !== yo.closer) throw new Aviso("Esa llamada no es tuya.");
  const nota = String(b.nota ?? "").trim().slice(0, 1000);
  if (yo.simular) return { simulado: true };
  if (!nota) { await sb.from("cita_nota").delete().eq("cita_id", c.id); return { ok: true }; }
  await ghl("POST", `/contacts/${c.contact_id}/notes`, { body: `Para la llamada del ${diaDe(c.start_time).split("-").reverse().slice(0, 2).join("/")} a las ${hora(c.start_time)}: ${nota}` });
  const { error } = await sb.from("cita_nota").upsert({ cita_id: c.id, nota, at: new Date().toISOString(), quien: yo.id });
  if (error) throw new Aviso("La nota quedó en GHL, pero no en el calendario. Prueba de nuevo.");
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({})) as Obj;
    let yo: Yo;
    const clave = req.headers.get("x-sync-key");
    if (clave) {
      const { data: ok } = await sb.rpc("check_sync_key", { k: clave });
      if (!ok) return json({ error: "forbidden" }, 403);
      yo = { id: null, closer: b.como ?? null, todo: !b.como, simular: b.simular === true };
    } else {
      const { data: u } = await sb.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
      if (!u?.user) return json({ error: "Tu sesión venció. Entra de nuevo." }, 401);
      const { data: m } = await sb.from("dashboard_members").select("role, closer_name, vista_total").eq("user_id", u.user.id).maybeSingle();
      yo = { id: u.user.id, closer: m?.closer_name ?? null, todo: !!m?.vista_total || m?.role === "finanzas" };
      if (!m || (!yo.todo && !(m.role === "closer" && yo.closer))) return json({ error: "No tienes permiso para mover llamadas." }, 403);
    }
    if (b.accion === "dia") return json(await dia(b, yo));
    if (b.accion === "mover") return json(await mover(b, yo));
    if (b.accion === "nota") return json(await notar(b, yo));
    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    if (e instanceof Aviso) return json({ error: e.message }, 400);
    console.error(String(e).slice(0, 300));
    return json({ error: "No se pudo mover. Prueba de nuevo." }, 500);
  }
});

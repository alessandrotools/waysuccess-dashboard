// Reparto por nicho e ingresos (Agustín, 01-01-2027). Reemplaza el reparto solo por ingresos (v16).
// - $50k o más y FUERA del nicho (ninguno de estos, ecommerce, otros rubros) -> SIEMPRE Ale. Ale no toma nada más.
// - Del nicho -> Luca y Natalia. Con $20k o más se prefiere a Luca si tiene ese turno; si no, queda con Natalia. Ingresos $10k-$20k: queda donde cayó.
// - Ale está en el equipo del calendario con horario propio (desde el 02-01). Si le cae un lead del nicho, pasa a Luca o Natalia si tienen el turno.
// - Interruptor: settings.ale_recibe_citas. En false (Ale sin Google conectado en GHL = citas sin enlace de Meet) la cita queda donde cayó,
//   anotada como ESPERA; al pasarlo a true, el cron mueve solo todas las que esperaban.
// - Solo entran los que el workflow "02 - Agendas VSL" dio por calificados (tag "lead_agenda_vsl"): los demás los cancela él.
// - Si no se puede: la cita queda donde cayó y va un aviso a Agustín por Telegram.
// - Las citas se mueven con toNotify:false: no se repiten la confirmación ni el WhatsApp al lead.
// Se mantienen: tag "closer-fijo" = no se toca; una sola decisión por cita; solo citas creadas hace 30 min o menos
// (lo que alguien mueve a mano después se respeta).
// Cron cada minuto. Body opcional: { dry:true } decide sin escribir; { evaluar:"<eventId>" } simula una cita (NUNCA escribe);
// { fijar:{contact_id,user} } pone "closer-fijo" y pasa sus próximas citas a ese closer.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const GHL = Deno.env.get("GHL_PIT_TOKEN")!;
const LOC = Deno.env.get("GHL_LOCATION_ID")!;
const TG = Deno.env.get("TELEGRAM_BOT_TOKEN");
const H = { Authorization: `Bearer ${GHL}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" };
const API = "https://services.leadconnectorhq.com";
const CALS = ["7SNm0NGnthgEIWCbOf05"]; // ads (30-12-2026: orgánico e inmigración borrados en GHL)
const LUCA = "8Ik8wFHag273XhAacKpC", ALE = "0SRGEsde2BL8BjTKf6g6", NATALIA = "4u64JXBtQ4QOZEBQSKaO", CARLOS = "dKsemMqeHIOxVAChxiJg", AGUSTIN = "1Mn4F9kfqXUP7Y9tJ4pm";
type Tipo = "ale" | "dfy" | "junior";
// Mismo criterio que nicho_grupo() = "Otro rubro" en la base. Sin respuesta de nicho NO se considera fuera.
const DEL_NICHO = /inmigra|profesional|contad|contab|abogad|mortgage|constru|desarroll|coach|mentor|consultor|infoprod|academi|market|segur/i;
const OTRO_RUBRO = /ninguno de estos|real ?est?ate|realtor|e-?commerce|remodel|roof|techo|paint|pintura|floor|hvac|gutter|gabinete|water damage|mejoras a la casa|contratista|^\s*gc\s*$|contractor|ferreter|seguridad/i;
const fueraDelNicho = (n: string | null) => !!n?.trim() && (OTRO_RUBRO.test(n) || !DEL_NICHO.test(n));
const NAME: Record<string, string> = {
  [LUCA]: "Luca", [ALE]: "Ale", [CARLOS]: "Carlos", [AGUSTIN]: "Agustín", [NATALIA]: "Natalia", rL66Kzg6Z3trUf84eBiI: "Laura",
  wipy7VMEUeRtKU5b6prf: "Carmenza", S0qL6SWWplrC9RzTuDuR: "Diana",
};
const NICHO = "Zx82M03hxVfg98NtIvGD", INGRESOS = "HiWwvpsTtDZMXR3ideKY", QUIZ_FACT = "KO4UpKfZCa61A1MN4qg8";
const PIPE = "kW8pBFCaVVZJ1pw9okvh", CLOSER_CF = "eDFc3YKm41aXOXf7UR8m";
const CALIFICADO = "lead_agenda_vsl", FIJO = "closer-fijo";
const RECIENTE = 30 * 60_000, BUFFER = 10 * 60_000;
const ESPERA = "espera: Ale sin Google conectado en GHL";
const aleRecibe = async () => (await sb.from("settings").select("value").eq("key", "ale_recibe_citas").maybeSingle()).data?.value === true;
const ACTIVA = (s: string) => !["cancelled", "invalid", "noshow"].includes(s);

async function api(method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j: any = null; try { j = JSON.parse(t); } catch { /* texto */ }
  return { status: r.status, json: j };
}

async function contacto(id: string) {
  const r = await api("GET", `/contacts/${id}`);
  const c = r.json?.contact ?? {};
  const val = (f: string) => { const v = (c.customFields ?? []).find((x: any) => x.id === f)?.value; return (Array.isArray(v) ? v[0] : v) || null; };
  const tags = (c.tags ?? []).map((t: string) => String(t).toLowerCase());
  const ingreso: string | null = val(INGRESOS) ?? val(QUIZ_FACT);
  const nicho: string | null = val(NICHO);
  const tipo: Tipo | null = !ingreso ? null
    : /^\s*\$?\s*(50|250)k/i.test(ingreso) && fueraDelNicho(nicho) ? "ale"
    : /^\s*\$?\s*(5|10)k\s*a\s*\$?\s*20k/i.test(ingreso) ? "junior" : /^\s*\$?\s*(20|50|250)k/i.test(ingreso) ? "dfy" : null;
  return {
    ok: r.status < 300, ingreso, nicho, calificado: tags.includes(CALIFICADO), fijo: tags.includes(FIJO), tipo,
    nombre: `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || "Sin nombre",
  };
}

async function eventosDe(userId: string, from: number, to: number) {
  const r = await api("GET", `/calendars/events?locationId=${LOC}&userId=${userId}&startTime=${from}&endTime=${to}`);
  if (r.status >= 300) throw new Error(`eventos ${r.status}`); // sin agenda leída no se decide nada
  return (r.json?.events ?? []).filter((e: any) => ACTIVA(e.appointmentStatus ?? ""));
}
const ms = (x: string) => new Date(x).getTime();
const choca = (a: any, b: any) => ms(a.startTime) < ms(b.endTime) + BUFFER && ms(b.startTime) < ms(a.endTime) + BUFFER;

// Turno realmente ofrecido por GHL para ese closer (respeta horario de trabajo y bloqueos, no solo citas).
async function turnoLibre(cal: string, userId: string, inicio: number) {
  const r = await api("GET", `/calendars/${cal}/free-slots?startDate=${inicio - 3600_000}&endDate=${inicio + 86400_000}&userId=${userId}`);
  return Object.values(r.json ?? {}).some((d: any) => (d?.slots ?? []).some((s: string) => ms(s) === inicio));
}

async function reasignar(ev: any, userId: string) {
  const r = await api("PUT", `/calendars/events/appointments/${ev.id}`, {
    calendarId: ev.calendarId, startTime: ev.startTime, endTime: ev.endTime, assignedUserId: userId, ignoreFreeSlotValidation: true, toNotify: false,
  });
  if (r.status < 300) await duenoDeLaOportunidad(ev.contactId, userId);
  return r.status;
}

// La oportunidad abierta siempre a nombre de quien tiene la llamada. También cuando la cita no se mueve: quien vuelve a agendar
// trae su oportunidad vieja con otro responsable y el closer no la encontraba en su pipeline (Nery Flores, 02-01-2027).
async function duenoDeLaOportunidad(contactId: string, userId: string) {
  const o = await api("GET", `/opportunities/search?location_id=${LOC}&pipeline_id=${PIPE}&contact_id=${contactId}&limit=5`);
  if (o.status >= 300) throw new Error(`oportunidad ${o.status}`);
  for (const opp of o.json?.opportunities ?? []) {
    if (opp.status !== "open") continue;
    const cf = (opp.customFields ?? []).find((f: any) => f.id === CLOSER_CF);
    if (opp.assignedTo === userId && (cf?.fieldValueString ?? cf?.fieldValue ?? cf?.value) === NAME[userId]) continue;
    const p = await api("PUT", `/opportunities/${opp.id}`, { assignedTo: userId, customFields: [{ id: CLOSER_CF, field_value: NAME[userId] }] });
    if (p.status >= 300) throw new Error(`no se pudo asignar la oportunidad (${p.status})`);
  }
}

const log = (row: Record<string, unknown>) => sb.from("asignaciones_closer").upsert({ ...row, at: new Date().toISOString() });

async function avisar(texto: string) {
  if (!TG) return;
  const { data } = await sb.from("control_bot_miembros").select("chat_id").eq("activo", true).eq("rol", "owner");
  for (const m of data ?? []) {
    await fetch(`https://api.telegram.org/bot${TG}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: m.chat_id, text: texto, disable_web_page_preview: true }),
    }).catch(() => {});
  }
}

async function equipo(cal: string): Promise<string[]> {
  const r = await api("GET", `/calendars/${cal}`);
  if (r.status >= 300) throw new Error(`calendario ${r.status}`);
  return (r.json?.calendar?.teamMembers ?? []).map((m: any) => m.userId);
}

const ventana = (ini: number) => [ini - 4 * 3600_000, ini + 4 * 3600_000] as const;
const pisa = (a: any, b: any) => ms(a.startTime) < ms(b.endTime) && ms(b.startTime) < ms(a.endTime);

// 02-01-2027: Ale tiene horario y Google conectado. Se le pasa solo si no tiene otra llamada y GHL le ofrece ese turno
// (lo que en su Google está «Disponible» no lo ocupa; lo «Ocupado» y lo que queda fuera de su horario, sí).
async function ocupadoAle(ev: any): Promise<string | null> {
  const ini = ms(ev.startTime);
  if ((await eventosDe(ALE, ...ventana(ini))).some((x: any) => x.id !== ev.id && pisa(x, ev))) return "Ale ya tiene otra llamada a esa hora";
  return await turnoLibre(ev.calendarId, ALE, ini) ? null : "Ale tiene ese horario ocupado en su Google o fuera de su horario";
}

// Decide sin escribir: queda | movida | alerta
async function decidir(ev: any, tipo: Tipo) {
  const ini = ms(ev.startTime), actual = ev.assignedUserId, enEquipo = await equipo(ev.calendarId);
  if (tipo === "ale") {
    if (actual === ALE) return { accion: "queda", a: ALE };
    if (!enEquipo.includes(ALE)) return { accion: "alerta", a: null, motivo: "Ale no está en el equipo del calendario" };
    if (!await aleRecibe()) return { accion: "queda", a: actual, nota: ESPERA };
    const ch = await ocupadoAle(ev);
    return ch ? { accion: "alerta", a: null, motivo: ch } : { accion: "movida", a: ALE };
  }
  // Del nicho: si cayó en Ale hay que sacarla; si no, solo se busca a Luca para los de $20k o más.
  if (actual !== ALE && (tipo === "junior" || actual === LUCA)) return { accion: "queda", a: actual };
  for (const u of actual === ALE ? [LUCA, NATALIA] : [LUCA]) {
    if (!enEquipo.includes(u)) continue;
    const ocupado = (await eventosDe(u, ...ventana(ini))).some((x: any) => x.id !== ev.id && choca(x, ev));
    if (!ocupado && await turnoLibre(ev.calendarId, u, ini)) return { accion: "movida", a: u };
  }
  return actual === ALE ? { accion: "alerta", a: null, motivo: "es del nicho y ni Luca ni Natalia tienen ese turno libre" } : { accion: "queda", a: actual, nota: "sin turno de Luca" };
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  const dry = !!body.dry;

  if (body.evaluar) {
    const g = await api("GET", `/calendars/events/appointments/${body.evaluar}`);
    const ev = g.json?.appointment ?? g.json?.event ?? g.json;
    if (!ev?.id) return Response.json({ error: "cita no encontrada", status: g.status }, { status: 404 });
    const c = await contacto(ev.contactId), d: any = c.tipo ? await decidir(ev, c.tipo) : null;
    if (!d) return Response.json({ simulacion: true, contacto: c, accion: "ninguna", motivo: "sin rango de ingresos que se reparta" });
    return Response.json({ simulacion: true, contacto: c, inicio: ev.startTime, de: NAME[ev.assignedUserId] ?? ev.assignedUserId, a: d.a && NAME[d.a], accion: d.accion, motivo: d.motivo, nota: d.nota });
  }

  if (body.fijar) {
    const { contact_id, user } = body.fijar;
    const uid = Object.keys(NAME).find((k) => NAME[k] === user);
    if (!contact_id || !uid) return Response.json({ error: `fijar necesita contact_id y user: ${Object.values(NAME).join(", ")}` }, { status: 400 });
    const tag = await api("POST", `/contacts/${contact_id}/tags`, { tags: [FIJO] });
    const n = Date.now();
    const rs = await Promise.all(CALS.map((c) => api("GET", `/calendars/events?locationId=${LOC}&calendarId=${c}&startTime=${n - 3 * 3600_000}&endTime=${n + 30 * 86400_000}`)));
    const citas = [];
    for (const ev of rs.flatMap((r) => r.json?.events ?? []).filter((e: any) => e.contactId === contact_id && ACTIVA(e.appointmentStatus ?? ""))) {
      const st = await reasignar(ev, uid);
      citas.push({ appt_id: ev.id, st });
      await log({ appt_id: ev.id, contact_id, inicio: ev.startTime, tipo: "fijo", de_user: NAME[ev.assignedUserId] ?? ev.assignedUserId, a_user: user, accion: "fijada", detalle: { st, manual: true, calendario: ev.calendarId } });
    }
    const res = { fijar: { contact_id, user, tag: tag.status, citas } };
    await sb.from("sync_runs").insert({ source: "asignar-closer", ok: tag.status < 300, finished_at: new Date().toISOString(), detail: res });
    return Response.json(res);
  }

  const now = Date.now();
  const rs = await Promise.all(CALS.map((c) => api("GET", `/calendars/events?locationId=${LOC}&calendarId=${c}&startTime=${now}&endTime=${now + 14 * 86400_000}`)));
  const estado = Math.max(...rs.map((r) => r.status));
  const { data: esp } = await aleRecibe() ? await sb.from("asignaciones_closer").select("appt_id").eq("detalle->>nota", ESPERA).gte("inicio", new Date(now).toISOString()) : { data: [] };
  const esperan = new Set((esp ?? []).map((x: any) => x.appt_id));
  const nuevas = rs.flatMap((r) => r.json?.events ?? []).filter((e: any) => {
    const creada = Date.parse(e.dateAdded ?? e.createdAt ?? "");
    return ACTIVA(e.appointmentStatus ?? "") && e.contactId && NAME[e.assignedUserId] && creada && (now - creada <= RECIENTE || esperan.has(e.id));
  }).sort((a: any, b: any) => Date.parse(a.dateAdded ?? a.createdAt) - Date.parse(b.dateAdded ?? b.createdAt)); // si dos chocan, gana quien agendó primero
  const out: any[] = [];
  if (nuevas.length) {
    const { data: hechas, error } = await sb.from("asignaciones_closer").select("appt_id").in("appt_id", nuevas.map((e: any) => e.id));
    if (error) throw error;
    const listo = new Set((hechas ?? []).map((h: any) => h.appt_id));
    for (const ev of nuevas) {
      if (listo.has(ev.id) && !esperan.has(ev.id)) continue;
      const c = await contacto(ev.contactId);
      if (!c.calificado || !c.tipo || c.fijo) continue; // si el workflow todavía no puso el tag, se vuelve a mirar en el próximo minuto
      const de = NAME[ev.assignedUserId];
      const base = { appt_id: ev.id, contact_id: ev.contactId, inicio: ev.startTime, tipo: `reparto-${c.tipo}`, de_user: de };
      try {
        const d: any = await decidir(ev, c.tipo);
        const nuevo = d.a ? NAME[d.a] : null;
        if (dry) { out.push({ ...base, ...d, a: nuevo }); continue; }
        if (d.accion !== "movida") await duenoDeLaOportunidad(ev.contactId, ev.assignedUserId);
        if (d.accion === "alerta") {
          await log({ ...base, a_user: null, accion: "alerta", detalle: { motivo: d.motivo, calendario: ev.calendarId } });
        } else if (d.accion === "queda") {
          await log({ ...base, a_user: nuevo, accion: "queda", detalle: { calendario: ev.calendarId, nota: d.nota } });
        } else {
          const st = await reasignar(ev, d.a);
          if (st >= 300) throw new Error(`no se pudo mover la cita (${st})`);
          await log({ ...base, a_user: nuevo, accion: d.accion, detalle: { st, calendario: ev.calendarId } });
        }
        out.push({ ...base, a: nuevo, accion: d.accion, motivo: d.motivo });
        if (d.motivo) {
          const hora = new Date(ev.startTime).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
          await avisar(`⚠️ Cita con el closer equivocado: ${c.nombre}\n${hora} (Argentina) · ${c.ingreso ?? "sin ingresos"} · ${(c.nicho ?? "sin nicho").slice(0, 40)}\nCayó en ${de}. Motivo: ${d.motivo}.\nhttps://app.gohighlevel.com/v2/location/${LOC}/contacts/detail/${ev.contactId}`);
        }
      } catch (e) { out.push({ ...base, error: String(e) }); } // sin registro: se reintenta mientras sea reciente
    }
  }
  const res = { dry, nuevas: nuevas.length, cambios: out, events_status: estado };
  if (dry || out.length || estado >= 300)
    await sb.from("sync_runs").insert({ source: "asignar-closer", ok: estado < 300 && !out.some((o) => o.error), finished_at: new Date().toISOString(), detail: res });
  return Response.json(res);
});

// Resultado de cada llamada desde el dashboard (Agustín, 02-01-2027): se carga acá y GHL recibe el cambio.
// {accion:"leer", cita_id | opp_id} · {accion:"guardar", cita_id | opp_id, datos} · {accion:"asistencia", cita_id, vino} (Laura: solo si vino)
// Permisos: vista total y Laura, cualquiera; un closer, solo lo suyo.
// «No Show» le manda un mensaje automático al lead: solo se pasa si la persona lo elige (datos.no_show). «Intento de Triaje» no se toca nunca.
// Si el contacto ya tuvo otra llamada después, se guarda el resultado de esta y la oportunidad no se toca.
// Con x-sync-key: {como:"Luca"} actúa como ese closer; {simular:true} valida y devuelve lo que escribiría, sin escribir nada.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const LOC = Deno.env.get("GHL_LOCATION_ID")!;
const API = "https://services.leadconnectorhq.com", PIPELINE = "kW8pBFCaVVZJ1pw9okvh", TZ = "America/Santiago";
const CALS = ["7SNm0NGnthgEIWCbOf05", "Q5crAi9OAPOqzrg4cTgU", "sZdepV5YHrczI8waGvwZ"];
const H = { Authorization: `Bearer ${Deno.env.get("GHL_PIT_TOKEN")}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" };
const ETAPA: Record<string, string> = {
  P5: "79e3ee86-9c96-4452-abd6-a5cabf4bd0fc", P3: "00c394aa-2278-431d-a964-9883ddd52b6a", P1: "08400d43-c052-4aa0-95d1-0d701c97face",
  reserva: "2f3d001a-8714-4265-ac61-83d06c0cc0d3", compro: "548a9205-8a88-4870-be43-b25f02c2f71b", no_califica: "491091ec-726d-41cf-9b57-37f9ba8dbbaf",
  no_show: "0b87b0fc-d736-4829-80d0-09a9ae8c4f0f", por_reagendar: "34d84cc2-1d35-4345-a31f-7534c453e7e2",
};
const CLAVE = Object.fromEntries(Object.entries(ETAPA).map(([k, v]) => [v, k]));
const F = {
  asistio: "Vp3rYUo47OzLrgxol7yP", ofertado: "H3JJfIUflRDFxE0vnllM", oferta: "50leQ4Rh4kKu08aQOcRQ", grabacion: "2lrp6WvUZk1HcWPVLLCa", resumen: "nhcb5PnmbX0XNpav3ZvE",
  proximo: "cZQznvJEZOmObwid7Lgs", razon: "I1YDC7yUCv8z7eTWJQIl", noVenta: "Jd2qCnJz54LxGP5HPlCS", perdida: "Tps3Qa5SUKABPs5Nks3f", calificacion: "iBsP8fpGIsG4LOu8uIuv", closer: "eDFc3YKm41aXOXf7UR8m",
  reservo: "LxUEORMha7TgMuirQ1SO", montoReserva: "YfrnDC7TOq1W1WNSOGE5", razonReserva: "7bKEBs2DynGDsC90G6Zi", cobrado: "cQtlWKYlLm99Xe2r6mHQ", saldo: "n92CtwQu5OqNYk7hwvbs",
  planPago: "vbhiRxCKHaeUT9TUNzqC", metodo: "rhKzKMydHOcBUCjRrW3y", cuotas: "fFb4ZNXiDH9jhnvkSuGJ", cierre: "UmC8dTOZuUAU5xkYxNLN", cobroFecha: "b21wY5kT3kByWdbZpXJZ", cobroMonto: "T7WlzpunagSGPlFSklRz",
  reagendaFecha: "6hJPW8e3c83ZByrojw2a", reagendaRazon: "h5cP3kk6NvzouEdhHvD4", asistio2: "TJ38FB6oP6SQ66VwLyEy",
};
const OFERTA: Record<string, string> = { "22500": "DFY 30M $22.5k", "10000": "DFY 10M $10k" };
const MOTIVOS = ["Capacidad de pago", "Socio / pareja", "Contrato", "Está viendo otras opciones", "Confianza en la empresa", "Logístico", "Tiene que pensarlo", "Quiere hacerlo después", "No toma decisiones en caliente",
  "Confianza en Ale", "Confianza en el vehículo", "Capacidad de él mismo", "Caro", "Confianza en el closer", "Malas experiencias", "Miedo al éxito", "Ghosteó", "Lo quiere hacer por su cuenta"];
const OPC = {
  calificacion: ["Calificado", "Descalificado", "Anti-ICP"], planPago: ["Contado", "Reserva + saldo", "Cuotas", "Suscripción Whop", "Financiera"], metodo: ["Stripe", "Whop", "ACH", "Transferencia / Wire", "Financiera"],
  cuotas: ["1", "2", "3", "4", "5"], razonReserva: ["Puede comenzar mas tarde", "Movilizar recursos"], reagendaRazon: ["Conflicto de agenda", "Problema técnico", "Pidió otro día", "Reprogramó el closer", "Otro"],
};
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
  if (!r.ok) { console.error("GHL", r.status, method, path.split("?")[0], String(j?.message ?? "").slice(0, 300)); throw new Aviso(`GHL no respondió bien (${r.status}). No se guardó: prueba de nuevo.`); }
  return j;
}
const base = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) { console.error("base", r.error.message); throw new Aviso("No se pudo guardar en el dashboard. Prueba de nuevo."); } return r.data; };
const valor = (f: Obj) => f.fieldValueDate != null ? new Date(f.fieldValueDate).toISOString().slice(0, 10) : f.fieldValueNumber ?? f.fieldValueString ?? f.fieldValueArray ?? f.fieldValue ?? f.value ?? null;
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const fmt = (s: string) => new Date(s).toLocaleString("es-CL", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: TZ });
const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const una = (v: unknown, xs: string[], que: string, falta = true) => { const s = txt(v, 80); if (!s && !falta) return null; if (!xs.includes(s)) throw new Aviso(`Falta elegir ${que}.`); return s; };
const plata = (v: unknown, que: string, min: number | null) => { if (v == null || v === "") { if (min == null) return null; throw new Aviso(`Falta ${que}.`); } const n = Number(v); if (!isFinite(n) || n < (min ?? 0) || n > 1e6) throw new Aviso(`Revisa ${que}.`); return n; };
const fecha = (v: unknown, que: string, falta: boolean, futura = true) => { const s = txt(v, 10); if (!s && !falta) return null; if (!/^\d{4}-\d\d-\d\d$/.test(s) || isNaN(Date.parse(s))) throw new Aviso(`Falta ${que}.`); if (futura && s < hoy()) throw new Aviso(`Revisa ${que}: ya pasó.`); return s; };

/** La cita, la oportunidad y las otras llamadas del mismo contacto; corta si no es de quien pregunta. */
async function contexto(b: Obj, yo: Yo) {
  let contacto: string, cita: Obj | null = null, oppId: string | null = null;
  if (b.cita_id) {
    cita = base(await sb.from("ghl_appointments").select("id, contact_id, start_time, status, deleted").eq("id", String(b.cita_id)).maybeSingle());
    if (!cita || cita.deleted) throw new Aviso("No encuentro esa llamada. Actualiza la página.");
    contacto = cita.contact_id;
  } else {
    const s = base(await sb.from("com_opps_snap").select("id, contact_id, closer").eq("id", String(b.opp_id ?? "")).maybeSingle()) as Obj | null;
    if (!s) throw new Aviso("No encuentro ese lead. Actualiza la página.");
    if (!yo.todo && s.closer !== yo.closer) throw new Aviso("Ese lead no es tuyo.");
    contacto = s.contact_id; oppId = s.id;
  }
  const citas = (base(await sb.from("ghl_appointments").select("id, start_time").eq("contact_id", contacto).eq("deleted", false).in("calendar_id", CALS).not("status", "in", "(cancelled,invalid)").order("start_time")) ?? []) as { id: string; start_time: string }[];
  const ahora = Date.now(), pasadas = citas.filter((x) => Date.parse(x.start_time) <= ahora);
  if (!cita && pasadas.length) cita = pasadas[pasadas.length - 1];
  const closer = cita ? (base(await sb.rpc("cita_de_closer", { p_cita: cita.id })) as unknown as string | null) : null;
  if (b.cita_id && !yo.todo && closer !== yo.closer) throw new Aviso("Esa llamada no es tuya.");
  if (b.cita_id && Date.parse(cita!.start_time) > ahora) throw new Aviso("Esa llamada todavía no empezó.");
  const posterior = !!cita && pasadas.some((x) => Date.parse(x.start_time) > Date.parse(cita!.start_time));
  const futura = citas.find((x) => Date.parse(x.start_time) > ahora)?.start_time ?? null;
  let o: Obj | null;
  if (oppId) o = (await ghl("GET", `/opportunities/${oppId}`)).opportunity;
  else {
    const os = ((await ghl("GET", `/opportunities/search?location_id=${LOC}&pipeline_id=${PIPELINE}&contact_id=${contacto}&limit=20`)).opportunities ?? []) as Obj[];
    o = os.sort((a, z) => (a.status === "open" ? 0 : 1) - (z.status === "open" ? 0 : 1) || Date.parse(z.updatedAt) - Date.parse(a.updatedAt))[0] ?? null;
  }
  const cf: Obj = Object.fromEntries((o?.customFields ?? []).map((f: Obj) => [f.id, valor(f)]));
  const carga = cita ? base(await sb.from("com_llamada_carga").select("*").eq("cita_id", cita.id).maybeSingle()) as Obj | null : null;
  // Si ya asistió a otra llamada, esta es la segunda: un «No vino» no borra la primera asistencia
  const previa = cita ? ((base(await sb.from("com_llamada_carga").select("cita_id, oferta").eq("contact_id", contacto).eq("vino", "asistio").neq("cita_id", cita.id)) ?? []) as Obj[]).filter((p) => citas.some((z) => z.id === p.cita_id && Date.parse(z.start_time) < Date.parse(cita!.start_time))) : [];
  const k = base(await sb.from("ghl_contacts").select("full_name, email_norm").eq("id", contacto).maybeSingle()) as Obj | null;
  return { contacto, cita, closer, posterior, futura, previa, unica: pasadas.length <= 1, o, cf, carga, nombre: k?.full_name || k?.email_norm || "Sin nombre" };
}

async function leer(b: Obj, yo: Yo) {
  const { contacto, cita, closer, posterior, futura, unica, o, cf, carga: c, nombre } = await contexto(b, yo);
  // Desde la lista de seguimiento se edita el estado actual. Desde una llamada, lo que se cargó de esa llamada; lo de GHL solo si es la única que tuvo.
  const desdeOpp = !b.cita_id || (!c && unica);
  const etapa = o ? (o.status === "won" ? "compro" : CLAVE[o.pipelineStageId] ?? null) : null;
  const plan = Object.entries(OFERTA).find(([, v]) => v === cf[F.oferta])?.[0] ?? null;
  return {
    contact_id: contacto, nombre, cita: cita && { id: cita.id, inicio: cita.start_time, closer }, sin_oportunidad: !o, ganada: o?.status === "won", posterior, futura, etapa,
    completa: !!c?.completa_at, automatica: !!c && !c.completa_at && !c.updated_by && !!c.grabacion,
    datos: {
      vino: c?.vino ?? (desdeOpp && cf[F.asistio] ? (cf[F.asistio] === "Si" ? "asistio" : "no_vino") : null), oferta: c?.oferta ?? (desdeOpp && cf[F.ofertado] ? cf[F.ofertado] === "Si" : null), plan: c?.plan ?? (desdeOpp ? plan : null),
      resultado: desdeOpp ? (ETAPA[etapa ?? ""] && !["no_show", "por_reagendar"].includes(etapa!) ? etapa : c?.resultado ?? null) : c?.resultado ?? (c?.vino === "asistio" && !posterior && ["P5", "P3", "P1", "reserva", "compro"].includes(etapa ?? "") ? etapa : null),
      motivo: c?.objecion && MOTIVOS.includes(c.objecion) ? c.objecion : (c || desdeOpp) && !posterior ? cf[F.perdida] ?? cf[F.noVenta] ?? cf[F.razon] ?? null : null,
      proxima: (desdeOpp ? cf[F.proximo] : c?.proxima) ?? null, nota: c?.nota ?? "", grabacion: c?.grabacion ?? cf[F.grabacion] ?? "", minuto: c?.minuto_precio ?? null, pidio_pago: c?.pidio_pago ?? null, frase: c?.frase ?? "",
      calificacion: cf[F.calificacion] ?? null, valor: o?.monetaryValue || null, cobrado: cf[F.cobrado] ?? c?.cobrado ?? null, plan_pago: cf[F.planPago] ?? null, metodo: cf[F.metodo] ?? null, cuotas: cf[F.cuotas] ?? null,
      cobro_fecha: cf[F.cobroFecha] ?? null, monto_reserva: cf[F.montoReserva] ?? null, razon_reserva: cf[F.razonReserva] ?? null, reagenda_razon: cf[F.reagendaRazon] ?? null, reagenda_fecha: cf[F.reagendaFecha] ?? null, no_show: etapa === "no_show" ? true : null,
    },
    resumen: cf[F.resumen] ?? null,
  };
}

async function guardar(b: Obj, yo: Yo) {
  const d: Obj = b.datos ?? {}, x = await contexto(b, yo), { o, cf, cita, carga } = x;
  const vino = una(d.vino, ["asistio", "no_vino", "reprogramada"], "si asistió")!, fue = vino === "asistio";
  if (fue && typeof d.oferta !== "boolean") throw new Aviso("Falta marcar si ofertaste.");
  const oferta = fue ? (d.oferta as boolean) : null, plan = oferta ? una(d.plan, ["22500", "10000", "otro"], "qué plan ofreciste") : null;
  const res = fue ? una(d.resultado, ["compro", "reserva", "P5", "P3", "P1", "no_califica"], "en qué quedó")! : null, pago = res === "compro" || res === "reserva";
  if (pago && !oferta) throw new Aviso("Si compró o reservó, marca que ofertaste y con qué plan.");
  const motivo = fue && !pago && res !== "no_califica" ? una(d.motivo, MOTIVOS, "el motivo por el que no cerró") : null;
  const proxima = res === "P5" || res === "P3" ? fecha(d.proxima, "la próxima fecha de contacto", true) : null;
  const nota = txt(d.nota, 3000), grabacion = txt(d.grabacion, 500), frase = txt(d.frase, 1000);
  if (grabacion && !/^https:\/\//i.test(grabacion)) throw new Aviso("El enlace de la grabación tiene que empezar con https://");
  const minuto = fue && d.minuto != null && d.minuto !== "" ? Math.round(Number(d.minuto)) : null;
  if (minuto != null && !(minuto >= 0 && minuto <= 300)) throw new Aviso("Revisa el minuto del precio.");
  if (o?.status === "won" && res !== "compro") throw new Aviso("Este lead ya figura como cliente. Si la venta se cayó, avísale a Agustín.");

  const put: Obj = {}, campos: Obj = {};
  const pon = (id: string, v: unknown) => { if (v != null && v !== "" && String(cf[id] ?? "") !== String(v)) campos[id] = v; };
  const limpia = (id: string) => { if (cf[id] != null && cf[id] !== "") campos[id] = ""; };
  const etapa = (k: string) => { if (o && o.pipelineStageId !== ETAPA[k]) put.pipelineStageId = ETAPA[k]; };
  let cobrado: number | null = null;
  if (fue || !x.previa.length) pon(F.asistio, fue ? "Si" : "No");
  if (x.previa.length && vino !== "reprogramada") pon(F.asistio2, fue ? "Si" : "No");
  if (fue) {
    if (oferta || !x.previa.some((p) => p.oferta)) pon(F.ofertado, oferta ? "Si" : "No"); pon(F.oferta, OFERTA[plan ?? ""]); pon(F.grabacion, grabacion);
    pon(F.calificacion, res === "no_califica" ? una(d.calificacion || "Descalificado", OPC.calificacion, "la calificación") : una(d.calificacion, OPC.calificacion, "la calificación", false));
    etapa(res!);
    if (res === "P5" || res === "P3") { pon(F.proximo, proxima); pon(F.razon, motivo); if (res === "P5") pon(F.noVenta, motivo); else limpia(F.noVenta); limpia(F.perdida); }
    if (res === "P1") { pon(F.perdida, motivo); limpia(F.proximo); }
    if (res === "no_califica") { pon(F.perdida, d.calificacion === "Anti-ICP" ? "Anti-ICP" : "No califica"); limpia(F.proximo); }
    if (o && o.status !== "open" && res !== "compro") put.status = "open";
    if (pago) {
      const total = plata(d.valor, "el valor total de la venta", 1)!;
      if (o?.monetaryValue !== total) put.monetaryValue = total;
      if (res === "reserva") { const m = plata(d.monto_reserva, "el monto de la reserva", 1)!; cobrado = m; pon(F.reservo, "Si"); pon(F.montoReserva, m); pon(F.razonReserva, una(d.razon_reserva, OPC.razonReserva, "la razón de la reserva", false)); }
      else cobrado = plata(d.cobrado, "cuánto se cobró (0 si todavía nada)", 0)!;
      if (cobrado > total) throw new Aviso("Lo cobrado no puede ser más que el valor total.");
      pon(F.cobrado, cobrado); pon(F.saldo, total - cobrado);
      pon(F.metodo, una(d.metodo, OPC.metodo, "el método de cobro"));
      pon(F.planPago, res === "reserva" ? "Reserva + saldo" : una(d.plan_pago, OPC.planPago, "el plan de pago")); pon(F.cuotas, una(d.cuotas, OPC.cuotas, "las cuotas", false));
      if (total > cobrado) { const cf1 = fecha(d.cobro_fecha, "la fecha del próximo cobro", true); pon(F.cobroFecha, cf1); if (res === "reserva") pon(F.proximo, cf1); } else limpia(F.cobroFecha);
      if (res === "compro" && o?.status !== "won") { put.status = "won"; pon(F.cierre, hoy()); }
    }
  } else if (vino === "no_vino") {
    if (typeof d.no_show !== "boolean") throw new Aviso("Elige si lo pasamos a No Show.");
    if (d.no_show) etapa("no_show");
  } else {
    pon(F.reagendaRazon, una(d.reagenda_razon, OPC.reagendaRazon, "por qué se reprogramó")); pon(F.reagendaFecha, fecha(d.reagenda_fecha, "la fecha nueva", false));
    delete campos[F.asistio]; // no es una falta: la asistencia la define la próxima llamada
    if (!x.futura) etapa("por_reagendar"); // si ya tiene otra llamada agendada, sigue donde está
  }
  if (o && !cf[F.closer] && x.closer && ["Luca", "Ale", "Agustín"].includes(x.closer)) campos[F.closer] = x.closer;
  if (nota && nota !== (carga?.nota ?? "")) {
    const previo = String(cf[F.resumen] ?? ""), cab = `— ${cita ? fmt(cita.start_time) : fmt(new Date().toISOString())} · ${x.closer ?? yo.closer ?? "dashboard"} (cargado en el dashboard) —`;
    campos[F.resumen] = (carga?.nota && previo.includes(carga.nota) ? previo.replace(carga.nota, () => nota) : [previo, `${cab}\n${nota}`].filter(Boolean).join("\n\n")).slice(-9000);
  }
  const cs = Object.entries(campos).map(([id, v]) => ({ id, field_value: v }));
  if (cs.length) put.customFields = cs;
  const fila = cita && {
    cita_id: cita.id, contact_id: x.contacto, closer: x.closer, vino, oferta, plan, resultado: res, objecion: res === "no_califica" ? "No califica" : motivo, proxima: proxima ?? (vino === "reprogramada" ? fecha(d.reagenda_fecha, "la fecha nueva", false) : null),
    minuto_precio: minuto, pidio_pago: fue && typeof d.pidio_pago === "boolean" ? d.pidio_pago : null, frase: fue ? frase || null : null, cobrado, grabacion: grabacion || null, nota: nota || null,
    updated_at: new Date().toISOString(), updated_by: yo.id, completa_at: new Date().toISOString(),
  };
  const escribe = !!o && !x.posterior && Object.keys(put).length > 0;
  if (yo.simular) return { simulado: true, opp: o?.id ?? null, etapa_actual: o?.pipelineStageId ?? null, escribe, put, fila };
  // Primero GHL: si falla, la llamada sigue pendiente y se vuelve a pedir
  if (escribe) await ghl("PUT", `/opportunities/${o!.id}`, put);
  if (fila) base(await sb.from("com_llamada_carga").upsert(fila));
  return { ok: true, sin_oportunidad: !o, posterior: x.posterior };
}

/** Laura marca si vino. Queda en el dashboard y en «¿Asistió?» de GHL; no mueve la etapa. */
async function asistencia(b: Obj, yo: Yo) {
  const x = await contexto({ cita_id: b.cita_id ?? "-" }, yo), vino = una(b.vino, ["asistio", "no_vino"], "si asistió")!;
  if (x.o && !x.posterior && !x.previa.length && x.cf[F.asistio] !== (vino === "asistio" ? "Si" : "No") && x.o.status !== "won") await ghl("PUT", `/opportunities/${x.o.id}`, { customFields: [{ id: F.asistio, field_value: vino === "asistio" ? "Si" : "No" }] });
  base(await sb.from("com_llamada_carga").upsert({ cita_id: x.cita!.id, contact_id: x.contacto, closer: x.closer, vino, updated_at: new Date().toISOString(), updated_by: yo.id }));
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
      if (!m || (!yo.todo && !(m.role === "closer" && yo.closer))) return json({ error: "No tienes permiso para cargar llamadas." }, 403);
    }
    if (b.accion === "leer") return json(await leer(b, yo));
    if (b.accion === "guardar") return json(await guardar(b, yo));
    if (b.accion === "asistencia" && !yo.simular) return json(await asistencia(b, yo));
    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    if (e instanceof Aviso) return json({ error: e.message }, 400);
    console.error(String(e).slice(0, 300));
    return json({ error: "No se pudo guardar. Prueba de nuevo." }, 500);
  }
});

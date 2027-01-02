// Lectura de GHL cada minuto para «En vivo» (Agustín, 01-01-2027). Lee etapas, las 200 oportunidades más nuevas y las citas cercanas;
// después recorre el resto del pipeline (02-01-2027: un lead viejo que mueve un closer tardaba hasta 20 min) y, si algo cambió, rehace la foto de «En vivo».
// escribe SOLO lo que cambió. No borra nada y no escribe en GHL. sync-ghl sigue corriendo cada 20 min y es quien depura y trae el resto.
// El historial de etapas lo arma el trigger ghl_opportunities_events con la hora de GHL.
// ghl_vivo_estado.at = última lectura BUENA; si una falla, queda ok = false con el error y la pantalla lo avisa.
// Protegida con x-sync-key. pg_cron: cada minuto.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const LOC = Deno.env.get("GHL_LOCATION_ID")!;
const H = { Authorization: `Bearer ${Deno.env.get("GHL_PIT_TOKEN")}`, Version: "2021-07-28", Accept: "application/json" };
const API = "https://services.leadconnectorhq.com";
const PIPELINE = "kW8pBFCaVVZJ1pw9okvh", CALENDARIO = "7SNm0NGnthgEIWCbOf05";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function get(path: string, tries = 3): Promise<any> {
  const r = await fetch(API + path, { headers: H, signal: AbortSignal.timeout(20_000) });
  if (r.status === 429 && tries > 0) { await sleep(1500); return get(path, tries - 1); }
  const b = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`GHL ${r.status} ${path.split("?")[0]}: ${b?.message ?? ""}`);
  return b;
}
const bien = <T>(r: { data: T; error: { message: string } | null }, que: string): T => { if (r.error) throw new Error(`${que}: ${r.error.message}`); return r.data; };
const t = (x: unknown) => (x ? Date.parse(String(x)) : null);

// ── Mismas reglas que sync-ghl ──
const cfValue = (f: any) => f.fieldValueDate != null ? new Date(f.fieldValueDate).toISOString().slice(0, 10)
  : f.fieldValueNumber ?? f.fieldValueString ?? f.fieldValueArray ?? f.fieldValue ?? f.value ?? null;
function parseAttr(a: any) {
  const url: string | null = a?.url ?? a?.pageUrl ?? null;
  let q = new URLSearchParams();
  try { if (url) q = new URL(url).searchParams; } catch { /* url inválida */ }
  const isId = (v?: string | null) => !!v && /^\d{12,}$/.test(v);
  const content = q.get("utm_content") ?? a?.utmContent ?? null, term = q.get("utm_term") ?? a?.utmTerm ?? null;
  const adId = q.get("ad_id") ?? (isId(content) ? content : null);
  return {
    url, ad_id: isId(adId) ? adId : null,
    adset_id: isId(q.get("adset_id")) ? q.get("adset_id") : isId(term) ? term : null,
    campaign_id: isId(q.get("campaign_id")) ? q.get("campaign_id") : isId(q.get("utm_id")) ? q.get("utm_id") : null,
    utm_content: content, utm_campaign: q.get("utm_campaign") ?? a?.campaign ?? null,
  };
}
function contactRow(c: any) {
  const f = parseAttr(c.attributionSource), l = parseAttr(c.lastAttributionSource ?? c.attributionSource);
  const strip = (a: any) => { if (!a) return null; const { ip: _ip, userAgent: _ua, ...rest } = a; return rest; };
  const tel = String(c.phone ?? "").replace(/\D/g, "");
  return {
    id: c.id, date_added: c.dateAdded ?? null, email_norm: c.email ? c.email.trim().toLowerCase() : null, phone_norm: tel.length >= 7 ? tel.slice(-10) : null,
    full_name: [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.contactName || c.name || "",
    email: c.email ?? "", phone: c.phone ?? "", timezone: c.timezone ?? "", source: c.source ?? null, tags: c.tags ?? [],
    custom_fields: Object.fromEntries((c.customFields ?? []).map((x: any) => [x.id, x.value])),
    first_attr: strip(c.attributionSource), last_attr: strip(c.lastAttributionSource),
    first_url: f.url, first_ad_id: f.ad_id, first_adset_id: f.adset_id, first_campaign_id: f.campaign_id, first_utm_content: f.utm_content, first_utm_campaign: f.utm_campaign,
    last_url: l.url, last_ad_id: l.ad_id, last_adset_id: l.adset_id, last_campaign_id: l.campaign_id, last_utm_content: l.utm_content, last_utm_campaign: l.utm_campaign,
    synced_at: new Date().toISOString(),
  };
}

async function leer() {
  const ahora = new Date().toISOString();
  const base = `/opportunities/search?location_id=${LOC}&pipeline_id=${PIPELINE}&limit=100&order=added_desc`;
  const [pipes, p1, cal] = await Promise.all([
    get(`/opportunities/pipelines?locationId=${LOC}`), get(base),
    get(`/calendars/events?locationId=${LOC}&calendarId=${CALENDARIO}&startTime=${Date.now() - 36 * 3600e3}&endTime=${Date.now() + 16 * 864e5}`),
  ]);
  const p2 = p1.meta?.startAfterId ? await get(`${base}&startAfter=${p1.meta.startAfter}&startAfterId=${p1.meta.startAfterId}`) : { opportunities: [] };

  // 1) Etapas: el nombre se mantiene al día; el rol lo define una persona (una etapa nueva entra sin rol y la pantalla avisa)
  const stages = (pipes.pipelines ?? []).find((p: any) => p.id === PIPELINE)?.stages ?? [];
  if (!stages.length) throw new Error("GHL no devolvió las etapas del pipeline de venta");
  const guardadas = new Map((bien(await sb.from("ghl_etapas").select("*").eq("pipeline_id", PIPELINE), "ghl_etapas") ?? []).map((e: any) => [e.stage_id, e]));
  const etapas = stages.filter((s: any) => { const g = guardadas.get(s.id); return !g || g.nombre !== s.name || g.posicion !== s.position || Date.now() - (t(g.visto_at) ?? 0) > 6 * 3600e3; })
    .map((s: any) => ({ stage_id: s.id, pipeline_id: PIPELINE, nombre: s.name, posicion: s.position, rol: guardadas.get(s.id)?.rol ?? null, visto_at: ahora }));
  if (etapas.length) bien(await sb.from("ghl_etapas").upsert(etapas), "ghl_etapas");
  const nombre = new Map(stages.map((s: any) => [s.id, s.name]));
  const etapas_nuevas = stages.filter((s: any) => !guardadas.get(s.id)?.rol).map((s: any) => s.name);

  // 2) Citas: primero, para que la oportunidad nueva ya encuentre la suya
  const citas = (cal.events ?? []).filter((a: any) => a.contactId).map((a: any) => ({
    id: a.id, contact_id: a.contactId, calendar_id: a.calendarId, status: a.appointmentStatus ?? a.appoinmentStatus, start_time: a.startTime,
    date_added: a.dateAdded, assigned_user_id: a.assignedUserId ?? null, deleted: !!a.deleted, synced_at: ahora,
    meet: /^https:\/\//.test(a.address ?? "") ? a.address : null, // cambia al pasar la cita a otro closer
  }));
  const ca = new Map((citas.length ? bien(await sb.from("ghl_appointments").select("id,contact_id,calendar_id,status,start_time,assigned_user_id,deleted,meet").in("id", citas.map((c: any) => c.id)), "citas") ?? [] : []).map((a: any) => [a.id, a]));
  const citasN = citas.filter((c: any) => { const g: any = ca.get(c.id); return !g || g.status !== c.status || t(g.start_time) !== t(c.start_time) || g.assigned_user_id !== c.assigned_user_id || g.deleted !== c.deleted || g.calendar_id !== c.calendar_id || g.meet !== c.meet; });

  // 3) Oportunidades que cambiaron desde la última lectura
  const fila = (o: any) => ({
    id: o.id, name: o.name ?? null, assigned_to: o.assignedTo ?? null, cf: Object.fromEntries((o.customFields ?? []).map((f: any) => [f.id, cfValue(f)])),
    lost_reason_id: o.lostReasonId ?? null, last_stage_change_at: o.lastStageChangeAt ?? null, last_status_change_at: o.lastStatusChangeAt ?? null,
    contact_id: o.contactId ?? o.contact?.id, pipeline_id: o.pipelineId, stage_id: o.pipelineStageId, stage_name: nombre.get(o.pipelineStageId) ?? null,
    status: o.status, monetary_value: o.monetaryValue ?? null, source: o.source ?? null, created_at: o.createdAt, updated_at: o.updatedAt, synced_at: ahora,
  });
  // Solo las que cambiaron; con soloConocidas, las que la base todavía no tiene quedan para sync-ghl (que trae también su contacto)
  const cambiadas = async (crudas: any[], soloConocidas = false) => {
    const xs = [...new Map(crudas.map((o: any) => [o.id, o])).values()].map(fila), oa = new Map<string, any>();
    for (let i = 0; i < xs.length; i += 100) for (const o of bien(await sb.from("ghl_opportunities").select("id,updated_at,stage_id,status").in("id", xs.slice(i, i + 100).map((o) => o.id)), "oportunidades") ?? []) oa.set((o as any).id, o);
    return xs.filter((o) => { const g = oa.get(o.id); return !g ? !soloConocidas : t(g.updated_at)! < t(o.updated_at)! || (t(g.updated_at) === t(o.updated_at) && (g.stage_id !== o.stage_id || g.status !== o.status)); });
  };
  const opps = [...(p1.opportunities ?? []), ...(p2.opportunities ?? [])];
  if (!opps.length) throw new Error("GHL no devolvió oportunidades");
  const oppsN = await cambiadas(opps);

  // 4) Contactos que faltan, y los de citas recién creadas (las respuestas del formulario pueden llegar segundos después)
  const ids = [...new Set([...citasN.map((c: any) => c.contact_id), ...oppsN.map((o) => o.contact_id)].filter(Boolean))];
  const hay = new Set((ids.length ? bien(await sb.from("ghl_contacts").select("id").in("id", ids.slice(0, 200)), "contactos") ?? [] : []).map((c: any) => c.id));
  const recientes = citas.filter((c: any) => Date.now() - (t(c.date_added) ?? 0) < 10 * 60e3).map((c: any) => c.contact_id);
  const pedir = [...new Set([...recientes, ...ids.filter((i) => !hay.has(i))])].slice(0, 12);
  const contactos = (await Promise.all(pedir.map((id) => get(`/contacts/${id}`).then((b) => b.contact).catch(() => null)))).filter(Boolean).map(contactRow);
  if (contactos.length) bien(await sb.from("ghl_contacts").upsert(contactos), "ghl_contacts");
  if (citasN.length) bien(await sb.from("ghl_appointments").upsert(citasN), "ghl_appointments");
  if (oppsN.length) bien(await sb.from("ghl_opportunities").upsert(oppsN), "ghl_opportunities");

  // 5) El resto del pipeline. Si falla a mitad de camino, lo de arriba ya quedó guardado y el minuto siguiente lo vuelve a intentar.
  let resto = 0, viejas = 0, resto_error: string | undefined;
  try {
    const crudas: any[] = [];
    let m = p2.meta;
    for (let i = 0; i < 40 && m?.startAfterId; i++) { // tope: 4.000 oportunidades más
      const p = await get(`${base}&startAfter=${m.startAfter}&startAfterId=${m.startAfterId}`);
      if (!p.opportunities?.length) break;
      crudas.push(...p.opportunities); m = p.meta;
    }
    resto = crudas.length;
    const n = await cambiadas(crudas, true);
    viejas = n.length;
    if (n.length) bien(await sb.from("ghl_opportunities").upsert(n), "ghl_opportunities");
  } catch (e) { resto_error = String(e).slice(0, 200); }
  return { oportunidades: opps.length, resto, resto_error, citas: citas.length, cambios: { etapas: etapas.length, citas: citasN.length, oportunidades: oppsN.length, viejas, contactos: contactos.length }, etapas_nuevas };
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const t0 = Date.now();
  try {
    const detail = { ...await leer(), ms: Date.now() - t0 };
    bien(await sb.from("ghl_vivo_estado").upsert({ id: 1, at: new Date().toISOString(), ok: true, detail }), "ghl_vivo_estado");
    const c = detail.cambios;
    if (c.citas || c.oportunidades || c.viejas || c.contactos) await sb.rpc("refresh_en_vivo"); // si falla o ya hay una en curso, la hace el cron del minuto
    return Response.json(detail);
  } catch (e) {
    const error = String(e).slice(0, 300);
    const { data } = await sb.from("ghl_vivo_estado").update({ ok: false, detail: { error, desde: new Date().toISOString() } }).eq("id", 1).select("id");
    if (!data?.length) await sb.from("ghl_vivo_estado").insert({ id: 1, at: null, ok: false, detail: { error } });
    return Response.json({ error }, { status: 500 });
  }
});

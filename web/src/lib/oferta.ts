// 30-12-2026 (Agustín): tiers por nicho + ingreso reemplazan DFY / JessiK. Única definición en la base (tier_lead); acá solo se aplica.
// aplicar() también suma lo que cada closer carga en «Llamada por llamada», para que llegue a todas las pestañas y no solo a Comercial.
import { createContext, useCallback, useContext } from "react";
import { FECHA_INICIO_DATOS, bloque, diasEntre, enRango, ganadas, hoyISO, leads, pasa, semanas, type DashDatos, type Filtros, type Llamada } from "./metricas";

export type Plan = "22500" | "10000" | "otro";
export interface Carga { id: string; vino: string | null; oferta: boolean | null; plan: Plan | null; minuto: number | null; pago: boolean | null; objecion: string | null; frase: string | null; proxima: string | null; cobrado: number | null }
export interface MetaMes { mes: string; clientes: number; agendas: number; inversion: number; costo_agenda: number; asistencia: number; oferta: number; cierre: number; vendido: number | null }
export interface DatosOferta {
  tiers: [string, string, string, string | null][]; cargas: Carga[]; objeciones: { contact_id: string; fecha: string; o: string[] }[]; metas: MetaMes[]; oferta_hoja: string[];
  agendas_ads: [string, string, number][] | null; gasto: [string, number][] | null;
}
export const TIERS: Record<string, { nombre: string; quien: string; plan: Plan | null }> = {
  T1: { nombre: "T1", quien: "Nicho, US$50.000 al mes o más", plan: "22500" },
  T2: { nombre: "T2", quien: "Nicho, US$20.000 a 50.000", plan: "10000" },
  T3: { nombre: "T3", quien: "Nicho, hasta US$20.000", plan: "10000" },
  T4: { nombre: "T4", quien: "Otro rubro, US$50.000 o más", plan: null },
  Fuera: { nombre: "Fuera", quien: "Otro rubro, menos de US$50.000", plan: null },
  "Sin dato": { nombre: "Sin dato", quien: "No se sabe el rubro o el ingreso", plan: null },
};
export const ORDEN = ["T1", "T2", "T3", "T4", "Fuera", "Sin dato"];
export const PLAN: Record<Plan, string> = { "22500": "US$22.500", "10000": "US$10.000", otro: "Otro" };
export const TASAS = { asistencia: 0.65, oferta: 0.9, cierre: 0.15 }; // plan de enero; metas_mes manda si el mes está cargado

export function aplicar(d: DashDatos, o: DatosOferta | null): DashDatos {
  if (!o) return d;
  const porContacto = new Map(o.tiers.map((t) => [t[0], t])), porPersona = new Map(o.tiers.map((t) => [t[1], t]));
  const con = <R extends { contact_id: string | null; persona: string; tier: string | null }>(r: R): R => ({ ...r, tier: (porContacto.get(r.contact_id ?? "") ?? porPersona.get(r.persona))?.[2] ?? "Sin dato" });
  const cargas = new Map(o.cargas.map((c) => [c.id, c]));
  return {
    ...d, opps: d.opps.map(con), agendas: d.agendas.map(con), pagos: d.pagos.map(con),
    llamadas: d.llamadas.map((l): Llamada => {
      const x = con(l), c = cargas.get(l.id);
      if (!c?.vino) return x;
      const asistio = c.vino === "asistio";
      return { ...x, asistio, oferta: asistio && (c.oferta ?? x.oferta), carga: c };
    }),
  };
}

// ───────── Tier de un contacto, para las pestañas que traen su propia consulta ─────────
export const TierContext = createContext<Map<string, string>>(new Map());
export const useTier = () => { const m = useContext(TierContext); return useCallback((id: string | null | undefined) => m.get(id ?? "") ?? "Sin dato", [m]); };

// ───────── Meta del mes y ritmo ─────────
// Enero: gasto por semana del plan (5.000 / 6.500 / 8.500 / 10.000, desde el sábado 2). Los demás meses, parejo por día.
const RITMO: Record<string, [number, number, number][]> = { "2027-01": [[2, 10, 5000], [11, 17, 6500], [18, 24, 8500], [25, 31, 10000]] };
export function parteDelMes(ym: string, dia: number) {
  const fin = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate(), t = RITMO[ym];
  if (!t) return Math.min(1, dia / fin);
  const total = t.reduce((a, x) => a + x[2], 0);
  return t.reduce((a, [i, f, n]) => a + n * Math.min(1, Math.max(0, (dia - i + 1) / (f - i + 1))), 0) / total;
}
/** Meta solo si el período es el mes desde el día 1: contra 7 días sueltos no se puede comparar. */
export const metaDe = (o: DatosOferta | null, from: string, to: string) => (from.slice(0, 7) === to.slice(0, 7) && from.endsWith("-01") ? o?.metas.find((m) => m.mes.slice(0, 7) === from.slice(0, 7)) ?? null : null);

/** Meta para un período dentro de un mes con metas. Mes desde el día 1: la meta entera y la parte que toca hoy. Un día o una semana: solo su parte. */
export function metaPeriodo(o: DatosOferta | null, from: string, to: string) {
  const ym = from.slice(0, 7), m = ym === to.slice(0, 7) ? o?.metas.find((x) => x.mes.slice(0, 7) === ym) : null;
  if (!m) return null;
  const mes = from.endsWith("-01") && from !== to, hasta = parteDelMes(ym, +to.slice(8)), antes = parteDelMes(ym, +from.slice(8) - 1);
  return { m, mes, toca: mes ? hasta : null, parte: mes ? 1 : hasta - antes };
}

// ───────── Embudo por tier (mismas reglas que Resumen y Equipo: bloque()) ─────────
export function embudo(d: DashDatos, f: Filtros, from: string, to: string) {
  const L = leads(d);
  const de = (tier: string) => ({ tier, ...bloque(d, { ...f, tier }, from, to, {}, L) });
  const filas = ORDEN.filter((t) => f.tier === "Todos" || f.tier === t || (f.tier === "Nicho" && /^T[123]$/.test(t))).map(de);
  return { filas, nicho: de("Nicho"), foco: f.tier === "Todos" ? de("Nicho") : de(f.tier), total: { tier: "Total", ...bloque(d, f, from, to, {}, L) } };
}
export type FilaEmbudo = ReturnType<typeof embudo>["total"];

export interface Paso { k: "asistencia" | "oferta" | "cierre"; titulo: string; real: number | null; meta: number; a: number; b: number; faltan: number }
/** Tres pasos contra la meta. «Primero» = el desvío más firme: cuántos desvíos estándar por debajo de la meta está. Uno que puede ser casualidad (menos de 1,64) no se marca. */
export function pasos(b: FilaEmbudo, m: { asistencia: number; oferta: number; cierre: number }) {
  const cierreOferta = m.cierre / m.oferta;
  const p = (k: Paso["k"], titulo: string, a: number, t: number, meta: number): Paso => ({ k, titulo, a, b: t, meta, real: t ? a / t : null, faltan: Math.max(0, Math.round(t * meta - a)) });
  const xs = [p("asistencia", "Asisten", b.asistencias, b.agendas_sesion_pasada, m.asistencia), p("oferta", "Reciben la oferta", b.ofertas, b.asistencias, m.oferta), p("cierre", "Compran, de los que la reciben", b.cierres_totales, b.ofertas, cierreOferta)];
  const z = (x: Paso) => (x.a - x.b * x.meta) / Math.sqrt(x.b * x.meta * (1 - x.meta));
  const peor = xs.filter((x) => x.b >= 5 && z(x) <= -1.64).sort((x, y) => z(x) - z(y))[0];
  return { xs, primero: peor?.k ?? null };
}
export const gastoDe = (o: DatosOferta | null, from: string, to: string) => (o?.gasto ? o.gasto.reduce((a, [d, u]) => a + (enRango(d, from, to) ? Number(u) : 0), 0) : null);
/** 01-01-2027 (Agustín): la meta de agendas de ads cuenta TODAS las calificadas, también las de otro rubro. Sin tiers, agendasAds() sigue siendo solo del nicho. */
export const CALIFICADAS = ORDEN;
export const agendasAds = (o: DatosOferta | null, from: string, to: string, tiers = ["T1", "T2", "T3"]) => (o?.agendas_ads ? o.agendas_ads.reduce((a, [d, t, n]) => a + (enRango(d, from, to) && tiers.includes(t) ? n : 0), 0) : null);
export const porSemana = (o: DatosOferta | null) => semanas(o?.agendas_ads?.some(([d]) => d >= "2026-10-19") ? "2026-10-19" : FECHA_INICIO_DATOS, hoyISO()).slice(-10)
  .map((s) => ({ x: s.label, T1: agendasAds(o, s.ini, s.fin, ["T1"]) ?? 0, T2: agendasAds(o, s.ini, s.fin, ["T2"]) ?? 0, T3: agendasAds(o, s.ini, s.fin, ["T3"]) ?? 0, otro: agendasAds(o, s.ini, s.fin, ["T4", "Fuera", "Sin dato"]) ?? 0 }));

// ───────── La oferta, persona por persona: los que asistieron en el período ─────────
const NOMBRES: Record<string, string> = { "Querer hacerlo despues": "Querer hacerlo después", "Malas Experiencias": "Malas experiencias", "Confianza en el vehiculo": "Confianza en el vehículo", "No tomo decisiones en calietne": "No decide en caliente" };
export interface Persona { persona: string; contact_id: string | null; nombre: string; tier: string; closer: string; dia: string; oferta: boolean; soloHoja: boolean; compro: boolean; cobrado: number; etapa: string | null; abierta: boolean; objeciones: string[]; plan: Plan | null; minuto: number | null; pago: boolean | null; dias: number }
export function personas(d: DashDatos, o: DatosOferta | null, f: Filtros, from: string, to: string): Persona[] {
  const won = new Map<string, number>(), opp = new Map<string, DashDatos["opps"][number]>(), llam = new Map<string, Llamada[]>(), obj = new Map<string, Set<string>>();
  const hoja = new Set(o?.oferta_hoja ?? []);
  for (const x of ganadas(d)) won.set(x.persona, (won.get(x.persona) ?? 0) + Number(x.cobrado || 0));
  for (const x of d.opps) { const y = opp.get(x.persona); if (!y || (x.creada ?? "") > (y.creada ?? "")) opp.set(x.persona, x); }
  for (const l of d.llamadas) if (l.asistio) llam.set(l.persona, [...(llam.get(l.persona) ?? []), l]);
  for (const x of o?.objeciones ?? []) if (enRango(x.fecha, from, to)) obj.set(x.contact_id, new Set([...(obj.get(x.contact_id) ?? []), ...x.o.map((y) => NOMBRES[y] ?? y)]));
  return [...leads(d).values()].filter((l) => enRango(l.primeraAsistencia, from, to) && pasa(l, f)).map((l) => {
    const ls = llam.get(l.persona) ?? [], c = ls.map((x) => x.carga).filter((x) => !!x).pop() ?? null, op = opp.get(l.persona), ids = [...new Set(ls.map((x) => x.contact_id))];
    const motivos = new Set(ids.flatMap((i) => [...(obj.get(i ?? "") ?? [])]));
    if (c?.objecion) motivos.add(c.objecion);
    if (!motivos.size && op?.motivo?.trim()) motivos.add(op.motivo.trim());
    return { persona: l.persona, contact_id: ids[0] ?? null, nombre: op?.nombre ?? "—", tier: l.tier ?? "Sin dato", closer: l.closer ?? "Sin closer", dia: l.primeraAsistencia!, oferta: !!l.primeraOferta, soloHoja: !l.primeraOferta && hoja.has(l.persona), compro: won.has(l.persona), cobrado: won.get(l.persona) ?? 0,
      etapa: op?.etapa ?? null, abierta: op?.status === "open", objeciones: [...motivos], plan: c?.plan ?? null, minuto: c?.minuto ?? null, pago: c?.pago ?? null, dias: diasEntre(l.primeraAsistencia!, hoyISO()) };
  });
}

// ───────── Una ficha por lead del período: en qué quedó cada uno (portada «Hoy») ─────────
export type Salida = "novino" | "sinoferta" | "nocompro" | "cliente";
export interface Ficha { persona: string; contact_id: string | null; nombre: string; tier: string; closer: string; dia: string; salida: Salida; etapa: string | null; abierta: boolean; motivo: string; duda: boolean }
export function fichas(d: DashDatos, o: DatosOferta | null, f: Filtros, from: string, to: string): Ficha[] {
  const vinieron = personas(d, o, f, from, to), ya = new Set(vinieron.map((x) => x.persona)), L = leads(d), ahora = new Date().toISOString();
  const opp = new Map(d.opps.map((x) => [x.persona, x])), ultima = new Map<string, Llamada>();
  for (const l of d.llamadas) if (!["cancelled", "invalid"].includes(l.status)) { const y = ultima.get(l.persona); if (!y || (l.inicio ?? l.fecha) > (y.inicio ?? y.fecha)) ultima.set(l.persona, l); }
  // No vino = su última cita fue en el período, ya pasó y nunca asistió. 31-12: antes iba por el día en que reservó y en un día o una semana no coincidía con las asistencias.
  const faltaron = [...L.values()].filter((l) => !ya.has(l.persona) && !l.primeraAsistencia && pasa(l, f)).flatMap((l): Ficha[] => {
    const u = ultima.get(l.persona), op = opp.get(l.persona);
    if (!u || !enRango(u.fecha, from, to) || (u.inicio ?? u.fecha) > ahora) return [];
    return [{ persona: l.persona, contact_id: u.contact_id, nombre: op?.nombre ?? "Sin nombre", tier: l.tier ?? "Sin dato", closer: u.closer ?? "Sin closer", dia: u.fecha, salida: "novino", etapa: op?.etapa ?? null, abierta: op?.status === "open", motivo: "", duda: false }];
  });
  return [...faltaron, ...vinieron.map((x): Ficha => ({ persona: x.persona, contact_id: x.contact_id, nombre: x.nombre, tier: x.tier, closer: x.closer, dia: x.dia, salida: x.compro ? "cliente" : x.oferta ? "nocompro" : "sinoferta", etapa: x.etapa, abierta: x.abierta, motivo: x.objeciones.join(", "), duda: x.soloHoja && !x.compro }))];
}
/** Llamadas que vienen, con lo que hay que ofrecer. */
export function proximas(d: DashDatos, f: Filtros) {
  const ahora = new Date().toISOString(), nom = new Map(d.opps.map((x) => [x.persona, x.nombre]));
  return d.llamadas.filter((l) => l.inicio && l.inicio > ahora && !["cancelled", "invalid", "noshow"].includes(l.status) && pasa(l, f)).sort((a, b) => a.inicio!.localeCompare(b.inicio!))
    .map((l) => ({ id: l.id, contact_id: l.contact_id, nombre: nom.get(l.persona) ?? "Sin nombre", tier: l.tier ?? "Sin dato", closer: l.closer ?? "Sin closer", inicio: l.inicio! }));
}

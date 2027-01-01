// 28-12-2026 (Agustín): control comercial, llamada por llamada y por closer. 31-12: por día, semana o mes, con el mismo filtro de período que las demás pestañas.
// Fuente: RPC control_periodo(p_from, p_to), calculada en vivo. Las alarmas usan 7 días: con pocas llamadas, un solo día engaña.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { rpcReintento } from "../../lib/supabase";
import { addDays, iso } from "../../lib/format";
import { CALIFICADAS, PLAN, agendasAds, parteDelMes, useTier, type DatosOferta } from "../../lib/oferta";
import { TierDe, Kpi, Panel, Seg, Tabla, dec, ghlContacto, money, num, pct } from "../ui";
import { Candidatos, FormAgenda, FormLlamada, META, MiCorreccion, PorOrigen, Revisar, UnoAUno, useGestion } from "./Gestion";
import { ClosersDatos, Seguimientos } from "./ClosersDatos";
import { Grabaciones, type DatosGrabaciones } from "./Grabaciones";
import { MetasMes } from "./MetasMes";
import { EnVivo } from "./EnVivo";
import { diasEntre, enRango, esNicho, ganadas, semanas, type DashDatos } from "../../lib/metricas";
import { FichaProtocolo, Protocolos, medir } from "./Protocolos";

export interface Tramo { tramo: "dia" | "sem" | "serie" | "sem_ant" | "mes"; clave: string; citas: number; asistio: number; no_vino: number; sin_resultado: number; por_venir: number; oferta: number; oferta_sin_dato: number; cierres: number; sin_fecha: number; pidio_pago: number; pago_sin_dato: number }
export interface Llamada {
  id: string; contact_id: string; nombre: string; inicio: string; closer: string; producto: string; ingresos: string | null;
  resultado: "asistio" | "no_vino" | "sin_resultado" | "por_venir" | "en_curso" | "reprogramada"; oferta: boolean | null; cerro: boolean;
  objecion: string | null; etapa: string | null; proxima: string | null; seguimiento: string | null; sin_fecha: boolean;
  minuto_precio: number | null; pidio_pago: boolean | null; frase: string | null; cobrado: number | null; grabacion: string | null; cargada: string | null;
  vino_cargado: "asistio" | "no_vino" | "reprogramada" | null; oferta_cargada: boolean | null; objecion_cargada: string | null; proxima_cargada: string | null;
}
interface Pendiente { id: string; contact_id: string; nombre: string; inicio: string; closer: string; producto: string; ingresos: string | null; etapa: string | null; falta: string }
export interface Agenda { id: string; contact_id: string; nombre: string; creada: string; llamada: string; closer: string; producto: string; ingresos: string | null; cancelada: boolean; minutos: number | null; setter: string | null; confirmada: string | null; confirmo: boolean | null; decide: string | null; nota: string | null }
export interface Datos {
  dia: string; ahora: string; sync_ghl: string | null; sync_hoja: string | null; tramos: Tramo[]; llamadas: Llamada[]; pendientes: Pendiente[]; agendas: Agenda[];
  canceladas: number; ventas: { n: number; vendido: number; cobrado: number };
  rol: "manager" | "closer" | "setter"; yo?: string; ventas_mes: { closer: string; n: number; vendido: number; cobrado: number }[]; agendas_mes: number;
}

const TZ = "America/Santiago";
const VACIO: Omit<Tramo, "tramo" | "clave"> = { citas: 0, asistio: 0, no_vino: 0, sin_resultado: 0, por_venir: 0, oferta: 0, oferta_sin_dato: 0, cierres: 0, sin_fecha: 0, pidio_pago: 0, pago_sin_dato: 0 };
const RES: Record<Llamada["resultado"], [string, string]> = {
  asistio: ["Asistió", "cd-ok"], no_vino: ["No vino", "cd-mal"], sin_resultado: ["Sin cargar", "cd-falta"],
  por_venir: ["Por venir", ""], en_curso: ["En curso", ""], reprogramada: ["Reprogramada", ""],
};
const r = (a: number, b: number) => (b > 0 ? a / b : null);
const conResultado = (t: Omit<Tramo, "tramo" | "clave">) => t.asistio + t.no_vino;
const hora = (s: string) => new Date(s).toLocaleTimeString("es", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const diaHora = (s: string | null) => (s ? new Date(s).toLocaleString("es", { timeZone: TZ, day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const largo = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
/** «Jueves, 31 de diciembre», «Diciembre» o «Del 25 al 31 de diciembre». */
export function nombrePeriodo(a: string, b: string) {
  if (a === b) return largo(a);
  const mes = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es", { month: "long" }), fin = iso(new Date(+b.slice(0, 4), +b.slice(5, 7), 0));
  if (a.slice(0, 7) !== b.slice(0, 7)) return `Del ${+a.slice(8)} de ${mes(a)} al ${+b.slice(8)} de ${mes(b)}`;
  return a.endsWith("-01") && (b === fin || b === hoyChile()) ? mes(a) : `Del ${+a.slice(8)} al ${+b.slice(8)} de ${mes(b)}`;
}
const corto = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es", { weekday: "short", day: "numeric" });
const diaDe = (s: string) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
const hoyChile = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const Lead = ({ x }: { x: { contact_id: string; nombre: string } }) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre || "—"}</a> : <>{x.nombre || "—"}</>; };
const Frac = ({ a, b, meta }: { a: number; b: number; meta?: number }) => {
  const v = r(a, b);
  return <span className={meta != null && v != null ? (v >= meta ? "cd-ok" : "cd-mal") : ""}>{b ? <>{pct(v)} <span className="muted">{a}/{b}</span></> : "—"}</span>;
};

type Vista = "vivo" | "dia" | "grabaciones" | "closers" | "seguimientos" | "protocolos" | "revisar" | "uno" | "origen" | "candidatos";
const VISTAS: [Vista, string][] = [["vivo", "En vivo"], ["dia", "Resumen"], ["grabaciones", "Grabaciones"], ["closers", "Closers y datos"], ["seguimientos", "Seguimientos"], ["protocolos", "Cómo levantar cada métrica"], ["revisar", "Revisar llamadas"], ["uno", "1 a 1"], ["origen", "Anuncios y objeciones"], ["candidatos", "Candidatos"]];
const CON_PERIODO: Vista[] = ["dia", "grabaciones", "closers", "origen", "uno"]; // las demás miran siempre hasta hoy

export function ControlDiario({ from, to, periodo, elegir, reloadKey: rk, o, datos, alCargar }: { from: string; to: string; periodo: ReactNode; elegir: (a: string, b?: string) => void; reloadKey: number; o: DatosOferta | null; datos: DashDatos | null; alCargar: () => void }) {
  const [vista, setVista] = useState<Vista>(() => { const q = new URLSearchParams(location.search), v = q.get("vista"); return VISTAS.find(([k]) => k === v)?.[0] ?? (q.get("dia") ? "dia" : "vivo"); }); // un enlace viejo a un día abre ese día
  const [n, setN] = useState(0);
  const [carga, setCarga] = useState<Llamada | null>(null);
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [prot, setProt] = useState<string | null>(() => new URLSearchParams(location.search).get("metrica"));
  const reloadKey = rk + n * 1000;
  const conPeriodo = CON_PERIODO.includes(vista), hoyCh = hoyChile();
  const desde = conPeriodo ? from : hoyCh, dia = conPeriodo ? (to > hoyCh ? hoyCh : to) : hoyCh, unDia = desde === dia; // dia = último día del período
  const tierDe = useTier();
  const [d, setD] = useState<Datos | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    rpcReintento<Datos>("control_periodo", { p_from: desde, p_to: dia }).then(({ data, error }) => {
      if (!vivo) return;
      setErr(error?.message ?? null);
      setD(data);
      setCargando(false);
    });
    return () => { vivo = false; };
  }, [desde, dia, reloadKey]);
  useEffect(() => { // el enlace guarda la vista para poder abrirla desde el calendario; el período lo guarda App
    const q = new URLSearchParams(location.search);
    q.set("vista", vista);
    if (vista !== "uno") q.delete("persona");
    if (prot) q.set("metrica", prot); else q.delete("metrica");
    history.replaceState(null, "", `${location.pathname}?${q}`);
  }, [vista, prot]);
  const [grab, setGrab] = useState<Record<string, string>>({}); // cita → video de Fathom
  useEffect(() => {
    let vivo = true;
    rpcReintento<DatosGrabaciones>("com_grabaciones", { p_from: desde, p_to: dia }).then(({ data }) => { if (vivo) setGrab(Object.fromEntries((data?.grabaciones ?? []).filter((x) => x.cita_id && x.share_url).map((x) => [x.cita_id!, x.share_url!]))); });
    return () => { vivo = false; };
  }, [desde, dia, reloadKey]);
  const { g, recargar: rg } = useGestion(dia, reloadKey);
  const recargar = useCallback(() => { setN((x) => x + 1); rg(); alCargar(); }, [rg, alCargar]);
  const manager = d?.rol === "manager", setter = d?.rol === "setter";

  const de = (t: Tramo["tramo"], c: string) => d?.tramos.find((x) => x.tramo === t && x.clave === c) ?? { tramo: t, clave: c, ...VACIO };
  const hoy = de("dia", "Total"), sem = de("sem", "Total");
  const closers = useMemo(() => (d?.tramos ?? []).filter((x) => x.tramo === "dia" && x.clave !== "Total").sort((a, b) => b.citas + b.por_venir - (a.citas + a.por_venir)), [d]);
  // Ventas por fecha de cierre, también las que no tienen una llamada cargada (referidos)
  const ventas = useMemo(() => { const m = new Map<string, number>(); if (datos) for (const x of ganadas(datos)) if (enRango(x.fecha_cierre, desde, dia)) { const c = x.closer ?? "Sin closer"; m.set(c, (m.get(c) ?? 0) + 1); } return m; }, [datos, desde, dia]);
  // Un día: los 14 anteriores para comparar. Un período: sus días, o sus semanas si pasa de un mes.
  const serie = useMemo(() => (!unDia ? (diasEntre(desde, dia) > 31 ? semanas(desde, dia) : Array.from({ length: diasEntre(desde, dia) + 1 }, (_, i) => iso(addDays(new Date(`${desde}T12:00:00`), i))).map((k) => ({ ini: k, fin: k }))).map(({ ini, fin }) => {
    const ls = (d?.llamadas ?? []).filter((x) => { const k = diaDe(x.inicio); return k >= ini && k <= fin; }), c = (f: (x: Llamada) => boolean) => ls.filter(f).length;
    const t = { asistio: c((x) => x.resultado === "asistio"), no_vino: c((x) => x.resultado === "no_vino"), sin_resultado: c((x) => x.resultado === "sin_resultado"), por_venir: c((x) => x.resultado === "por_venir" || x.resultado === "en_curso") };
    return { ...VACIO, tramo: "serie" as const, clave: ini, fin, ...t, citas: t.asistio + t.no_vino + t.sin_resultado, oferta: c((x) => !!x.oferta), oferta_sin_dato: c((x) => x.resultado === "asistio" && x.oferta == null), cierres: c((x) => x.cerro) };
  }).filter((x) => x.citas + x.por_venir > 0).reverse() : Array.from({ length: 14 }, (_, i) => iso(addDays(new Date(`${dia}T12:00:00`), -i))).map((k) => (d?.tramos.find((x) => x.tramo === "serie" && x.clave === k) ?? { tramo: "serie" as const, clave: k, ...VACIO })).map((x) => ({ ...x, fin: x.clave }))), [d, desde, dia, unDia]);
  const porSemana = serie.some((x) => x.fin !== x.clave);
  const llamadas = useMemo(() => (unDia ? d?.llamadas ?? [] : [...(d?.llamadas ?? [])].reverse()), [d, unDia]);
  const nuevas = useMemo(() => (unDia ? d?.agendas ?? [] : [...(d?.agendas ?? [])].reverse()), [d, unDia]);
  const sinCargar = (d?.pendientes ?? []).filter((p) => p.falta === "Resultado");
  const vivas = (d?.agendas ?? []).filter((a) => !a.cancelada), delNicho = vivas.filter((a) => esNicho(tierDe(a.contact_id))).length;
  const hojaVieja = d ? !d.sync_hoja || +new Date(d.ahora) - +new Date(d.sync_hoja) > 36e5 * 24 : false;

  // Qué se rompió, en el orden en que se ataca: primero si el dato es confiable; después, la cadena de punta a punta.
  // Agendas calificadas de ads en el mes, de todos los rubros, contra el plan (metas_mes). Enero sube por semana, no parejo.
  const calificadas = useMemo(() => {
    const m = o?.metas.find((x) => x.mes.slice(0, 7) === dia.slice(0, 7)) ?? null;
    return { van: agendasAds(o, `${dia.slice(0, 8)}01`, dia, CALIFICADAS), meta: m?.agendas ?? null, toca: m ? Math.floor(m.agendas * parteDelMes(dia.slice(0, 7), +dia.slice(8))) : null };
  }, [o, dia]);
  const metricas = useMemo(() => (d ? medir(d, g, dia, calificadas) : []), [d, g, dia, calificadas]);
  const roto = metricas.filter((x) => x.estado === "mal"), faltan = metricas.filter((x) => x.estado === "falta" || x.estado === "ver");
  const cerrarProt = useCallback(() => setProt(null), []);

  const vendidoMeta = useMemo(() => (g?.metas ? { mes: g.metas.mes, usd: Number(g.metas.meta_usd) } : null), [g]);
  const rompiendo = d && (
    <Panel titulo="Qué se está rompiendo" extra={<span className="muted">Una por vez, empezando por la primera</span>}>
      {roto.length ? <ol className="cd-roto">{roto.map((x) => <li key={x.clave}><div><b>{x.titulo}</b><span>{x.lee}{x.quien && ` ${x.quien}.`}</span></div><button className="btn-filtros" onClick={() => setProt(x.clave)}>Cómo levantarla</button></li>)}</ol> : <p className="nota">Todo dentro de meta.</p>}
      {faltan.map((x) => <p className="cd-sindato" key={x.clave}><span><span className="cd-falta">{x.titulo}.</span> {x.lee}</span><button className="link" onClick={() => setProt(x.clave)}>Cómo levantarla</button></p>)}
      {hojaVieja && dia < "2027-01-05" && <p className="nota">La planilla vieja quedó cortada el {diaHora(d.sync_hoja)}. Desde ahora cada llamada se carga acá, tocándola en «Llamada por llamada».</p>}
    </Panel>
  );

  const mover = (n: number) => elegir(iso(addDays(new Date(`${dia}T12:00:00`), n)));
  const esHoy = dia >= hoyCh, titulo = nombrePeriodo(desde, dia);
  const porCloser = d && manager && <Panel titulo="Por closer" extra={<span className="muted">Todas las llamadas, de todos los rubros</span>}>
          <Tabla rows={[...closers, ...[...ventas.keys()].filter((c) => !closers.some((x) => x.clave === c)).map((c) => ({ tramo: "dia" as const, clave: c, ...VACIO }))]} porPagina={12} vacio="Sin llamadas" cols={[
            { k: "c", label: "Closer", align: "l", get: (x) => x.clave },
            { k: "l", label: "Llamadas", get: (x) => num(x.citas + x.por_venir) },
            { k: "a", label: "Asistencia", get: (x) => <Frac a={x.asistio} b={conResultado(x)} meta={unDia ? undefined : META.asistencia} /> },
            { k: "o", label: "Oferta", get: (x) => <Frac a={x.oferta} b={x.asistio - x.oferta_sin_dato} meta={unDia ? undefined : META.oferta} /> },
            { k: "vt", label: "Ventas", get: (x) => num(ventas.get(x.clave) ?? 0) },
            { k: "x", label: "Tasa de cierre", get: (x) => <Frac a={ventas.get(x.clave) ?? 0} b={x.asistio} /> },
            { k: "s", label: "Sin resultado", get: (x) => <span className={x.sin_resultado ? "cd-falta" : ""}>{num(x.sin_resultado)}</span> },
            { k: "f", label: "Sin próxima fecha", get: (x) => <span className={x.sin_fecha ? "cd-mal" : ""}>{num(x.sin_fecha)}</span> },
          ]} />
          <p className="nota">Tasa de cierre = ventas cerradas en estas fechas sobre llamadas a las que asistieron; meta {pct(META.cierre)}. Sirve para corregir llamadas. Para comparar closers entre sí, esperar a 20 asistencias de cada uno.</p>
        </Panel>;
  return (
    <div className="tab-col cd" aria-busy={cargando}>
      {conPeriodo && <div className="barra-2">{periodo}</div>}
      <div className="cd-cab">
        {conPeriodo && unDia && <button className="btn-filtros" onClick={() => mover(-1)} aria-label="Día anterior">‹</button>}
        <h1>{conPeriodo ? titulo : VISTAS.find(([k]) => k === vista)?.[1]}</h1>
        {conPeriodo && unDia && <button className="btn-filtros" onClick={() => mover(1)} disabled={esHoy} aria-label="Día siguiente">›</button>}
        <span className="muted">{cargando ? "Cargando…" : vista === "vivo" ? "Hora de Chile · se actualiza solo cada minuto" : `Hora de Chile · GHL al ${diaHora(d?.sync_ghl ?? null)}`}</span>
      </div>
      {err && <p className="error">Error: {err}</p>}
      {d && <Seg label="Vista" className="seg-grande" value={manager || vista === "vivo" ? vista : "dia"} onChange={setVista} options={manager ? VISTAS : VISTAS.slice(0, 2)} />}
      {!d ? (!cargando && !err && <div className="vacio">Sin acceso a esta sección.</div>)
        : vista === "vivo" ? <EnVivo recarga={n} cargar={setCarga} />
        : manager && vista !== "dia" ? (vista === "grabaciones" ? <Grabaciones from={desde} to={dia} reloadKey={reloadKey} /> : vista === "closers" ? <ClosersDatos from={desde} to={dia} reloadKey={reloadKey} abrirDia={(x) => { elegir(x); setVista("dia"); }} /> : vista === "seguimientos" ? <Seguimientos reloadKey={reloadKey} /> : vista === "protocolos" ? <>{rompiendo}<Protocolos metricas={metricas} abrir={setProt} /></> : vista === "origen" ? <PorOrigen from={desde} to={dia} reloadKey={reloadKey} /> : !g ? <div className="vacio">Cargando…</div>
          : vista === "revisar" ? <Revisar g={g} recargar={recargar} /> : vista === "uno" ? <UnoAUno d={d} g={g} dia={dia} recargar={recargar} /> : <Candidatos g={g} recargar={recargar} />)
        : <>
        {!manager && g && <MiCorreccion g={g} />}
        {/* Quien dirige ve acá solo cantidades de todos los rubros; las tasas van abajo, del nicho y contra la meta, para no mostrar dos porcentajes distintos de lo mismo */}
        {!setter && <div className={`kpis6 ${manager ? "cg-k4" : ""}`}>
          <Kpi label="Llamadas" value={num(hoy.citas + hoy.por_venir)} sub={hoy.citas + hoy.por_venir ? `${hoy.asistio} vinieron, ${hoy.no_vino} no${hoy.por_venir ? ` y ${hoy.por_venir} por venir` : ""}` : unDia ? "No hay llamadas este día" : "No hay llamadas en estas fechas"} />
          {!manager && <Kpi label="Asistencia" value={pct(r(hoy.asistio, conResultado(hoy)))} sub={`${hoy.asistio} de ${conResultado(hoy)}${unDia ? ` · 7 días ${pct(r(sem.asistio, conResultado(sem)))}` : ""}`} onClick={() => setProt("asistencia")} />}
          {!manager && <Kpi label="Oferta" value={pct(r(hoy.oferta, hoy.asistio - hoy.oferta_sin_dato))} sub={`${hoy.oferta} de ${hoy.asistio - hoy.oferta_sin_dato}${unDia ? ` · 7 días ${pct(r(sem.oferta, sem.asistio - sem.oferta_sin_dato))}` : ""}`} onClick={() => setProt("oferta")} />}
          {!manager && <Kpi label="Ventas" value={num(d.ventas.n)} sub={`Cobrado ${money(Number(d.ventas.cobrado))} · vendido ${money(Number(d.ventas.vendido))}`} onClick={() => setProt("cierre")} />}
          <Kpi label="Llamadas sin resultado" value={num(hoy.sin_resultado)} sub={hoy.sin_resultado ? "Falta cargar si vino o no" : unDia && sinCargar.length ? `Este día, ninguna. En 14 días, ${sinCargar.length}` : "Todo cargado"} tone={hoy.sin_resultado ? "alerta" : ""} onClick={() => setProt("sin_resultado")} />
          {manager && <Kpi label="Llamadas canceladas" value={num(d.canceladas)} sub="No cuentan en la asistencia" />}
          <Kpi label="Agendas nuevas" value={num(vivas.length)} sub={!vivas.length ? "Ninguna calificada" : manager ? "Calificadas, de todos los rubros y orígenes" : `${delNicho} del nicho y ${vivas.length - delNicho} de otro rubro`} onClick={() => setProt("contacto")} />
        </div>}

        {manager && datos && <MetasMes d={datos} o={o} from={desde} to={dia} nombre={titulo.charAt(0).toUpperCase() + titulo.slice(1)} vendidoMeta={vendidoMeta} abrir={setProt} />}

        {!unDia && porCloser}

        {!setter && <Panel titulo="Llamada por llamada" extra={<span className="muted">Toca una llamada para cargarla</span>}>
          <Tabla rows={llamadas} porPagina={25} onRow={setCarga} buscar={(x) => `${x.nombre} ${x.closer} ${x.objecion ?? ""}`} vacio={unDia ? "Sin llamadas este día" : "Sin llamadas en estas fechas"} cols={[
            { k: "h", label: unDia ? "Hora" : "Día y hora", align: "l", get: (x) => (unDia ? hora(x.inicio) : diaHora(x.inicio)) },
            { k: "n", label: "Lead", align: "l", get: (x) => <Lead x={x} /> },
            { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
            { k: "p", label: "Tier", align: "l", get: (x) => <TierDe id={x.contact_id} /> },
            { k: "i", label: "Factura", get: (x) => (x.ingresos ?? "—").replace(/\/Mes|USD/gi, "").trim() },
            { k: "r", label: "Resultado", get: (x) => <span className={RES[x.resultado][1]}>{x.cerro ? "Compró" : RES[x.resultado][0]}</span> },
            { k: "o", label: "Oferta", get: (x) => (x.resultado !== "asistio" ? "—" : x.oferta == null ? <span className="cd-falta">Sin cargar</span> : x.oferta ? "Sí" : <span className="cd-mal">No</span>) },
            { k: "pl", label: "Plan ofrecido", get: (x) => { if (x.resultado !== "asistio" || !x.oferta) return "—"; const p = o?.cargas.find((c) => c.id === x.id)?.plan; return p ? PLAN[p] : <span className="cd-falta">Sin cargar</span>; } },
            { k: "mp", label: "Min. del precio", get: (x) => (x.resultado !== "asistio" ? "—" : x.minuto_precio ?? <span className="cd-falta">—</span>) },
            { k: "pp", label: "Pidió el pago", get: (x) => (x.resultado !== "asistio" ? "—" : x.pidio_pago == null ? <span className="cd-falta">Sin cargar</span> : x.pidio_pago ? "Sí" : <span className="cd-mal">No</span>) },
            { k: "ob", label: "Objeción", align: "l", cls: () => "cd-obj", get: (x) => x.objecion ?? (x.resultado === "asistio" && !x.cerro ? <span className="cd-falta">Sin cargar</span> : "—") },
            { k: "px", label: "Próxima fecha", get: (x) => (x.proxima ? diaHora(x.proxima) : x.seguimiento ? `${+x.seguimiento.slice(8)}/${+x.seguimiento.slice(5, 7)}` : x.sin_fecha ? <span className="cd-mal">Sin fecha</span> : "—") },
            { k: "gr", label: "Grabación", get: (x) => (x.grabacion || grab[x.id] ? <a href={x.grabacion || grab[x.id]} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Abrir</a> : x.resultado === "asistio" ? <span className="cd-falta">Falta</span> : "—") },
          ]} />
        </Panel>}

        {unDia && porCloser}

        {!setter && <div className="fila2 cd-fila">
          <Panel titulo={unDia ? "Últimos 14 días" : porSemana ? "Semana por semana" : "Día por día"}>
            <Tabla rows={serie} porPagina={14} cols={[
              { k: "d", label: porSemana ? "Semana del" : "Día", align: "l", get: (x) => <button className="link" onClick={() => elegir(x.clave, x.fin)}>{porSemana ? `${+x.clave.slice(8)}/${+x.clave.slice(5, 7)}` : corto(x.clave)}</button> },
              { k: "l", label: "Llamadas", get: (x) => num(x.citas + x.por_venir) },
              { k: "a", label: "Asistencia", get: (x) => <Frac a={x.asistio} b={conResultado(x)} /> },
              { k: "o", label: "Oferta", get: (x) => <Frac a={x.oferta} b={x.asistio - x.oferta_sin_dato} /> },
              { k: "x", label: "Compraron", get: (x) => num(x.cierres) },
              { k: "s", label: "Sin cargar", get: (x) => <span className={x.sin_resultado ? "cd-falta" : ""}>{num(x.sin_resultado)}</span> },
            ]} />
          </Panel>
          <Panel titulo={`Pendientes de los closers · ${d.pendientes.length}`} extra={<span className="muted">{esHoy ? "Últimos 14 días" : `14 días hasta el ${+dia.slice(8)}/${+dia.slice(5, 7)}`}</span>}>
            <Tabla rows={d.pendientes} porPagina={13} onRow={(x) => elegir(diaDe(x.inicio))} buscar={(x) => `${x.nombre} ${x.closer} ${x.falta}`} vacio="Nada pendiente" cols={[
              { k: "f", label: "Llamada", align: "l", get: (x) => diaHora(x.inicio) },
              { k: "n", label: "Lead", align: "l", get: (x) => <Lead x={x} /> },
              { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
              { k: "p", label: "Tier", align: "l", get: (x) => <TierDe id={x.contact_id} /> },
              { k: "q", label: "Falta", get: (x) => <span className={x.falta === "Resultado" ? "cd-falta" : "cd-mal"}>{x.falta}</span> },
            ]} />
          </Panel>
        </div>}

        <Panel titulo="Agendas nuevas" extra={<span className="muted">{vivas.filter((a) => diaDe(a.llamada) === diaDe(a.creada)).length} de {vivas.length} para el mismo día · {manager || setter ? "toca una para cargar el contacto" : "calificadas"}</span>}>
          <Tabla rows={nuevas} porPagina={15} onRow={manager || setter ? setAgenda : undefined} vacio="Sin agendas calificadas nuevas" cols={[
            { k: "h", label: "Entró", align: "l", get: (x) => (unDia ? hora(x.creada) : diaHora(x.creada)) },
            { k: "n", label: "Lead", align: "l", get: (x) => <Lead x={x} /> },
            { k: "p", label: "Tier", align: "l", get: (x) => <TierDe id={x.contact_id} /> },
            { k: "l", label: "Llamada", get: (x) => (x.cancelada ? <span className="cd-mal">Cancelada</span> : diaHora(x.llamada)) },
            { k: "c", label: "Closer", get: (x) => x.closer },
            { k: "m", label: "Primer contacto", get: (x) => (x.minutos == null ? <span className="muted">Sin registro</span> : <span className={x.minutos <= META.minutos ? "cd-ok" : "cd-mal"}>{dec(Number(x.minutos), 0)} min</span>) },
            { k: "k", label: "Contactada o confirmada", get: (x) => (x.confirmo != null ? (x.confirmo ? <span className="cd-ok">Confirmó</span> : <span className="cd-mal">No confirmó</span>) : x.confirmada ? diaHora(x.confirmada) : "No") },
            { k: "q", label: "Quién decide", align: "l", get: (x) => x.decide ?? "—" },
            { k: "t", label: "Nota para el closer", align: "l", cls: () => "cd-obj", get: (x) => x.nota ?? "—" },
          ]} />
        </Panel>
        {agenda && <FormAgenda x={agenda} onClose={() => setAgenda(null)} alGuardar={recargar} />}
      </>}
      {carga && <FormLlamada x={carga} plan={o?.cargas.find((c) => c.id === carga.id)?.plan ?? null} onClose={() => setCarga(null)} alGuardar={recargar} />}
      {prot && d && <FichaProtocolo clave={prot} m={metricas.find((x) => x.clave === prot)} onClose={cerrarProt} />}
    </div>
  );
}

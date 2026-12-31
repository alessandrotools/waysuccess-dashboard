// 28-12-2026 (Agustín): «Closers y datos» = cómo va cada closer y qué dato está mal cargado. «Seguimientos» = la lista diaria que Ale llevaba en su calendario.
// Fuentes: RPC com_closers_datos(p_from, p_to) y com_seguimientos(). Solo lectura: se corrige en el CRM o abriendo el día en «El día».
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { rpcReintento } from "../../lib/supabase";
import { addDays, iso } from "../../lib/format";
import { ORDEN, useTier } from "../../lib/oferta";
import { TierDe, Kpi, Panel, Seg, Tabla, fecha, ghlContacto, money, num, pct } from "../ui";

interface Persona {
  p: string; contact_id: string | null; nombre: string; dia: string; citas: number; closer: string; closer_crm: string | null; closer_planilla: string | null; producto: string | null; fuente: string | null;
  tier: string | null; nicho: string | null; etapa: string | null; resultado: "asistio" | "no_vino" | "reprogramada" | "sin_resultado" | "solo_planilla"; vino: boolean; oferta: boolean; h_vino: boolean | null; h_oferta: boolean | null;
  descalifico: boolean; objecion: string | null; problemas: string[];
}
interface Venta { id: string; contact_id: string; nombre: string; dia: string; closer: string; producto: string | null; fuente: string | null; vendido: number; cobrado: number; pagado: number | null; problemas: string[] }
interface Datos { hoja_hasta: string | null; personas: Persona[]; ventas: Venta[] }
interface Seguimiento {
  id: string; contact_id: string; nombre: string; etapa: string; producto: string | null; fuente: string | null; telefono: string | null; closer: string; objecion: string | null; socio: boolean; oferta: boolean;
  ultima: string | null; dias: number | null; proxima: string | null; grupo: "p5" | "segunda" | "p3" | "rescate";
}

// clave → [nombre corto, qué hacer]
const PROB: Record<string, [string, string]> = {
  sin_resultado: ["Sin resultado", "Cargar si asistió o no"],
  oferta_solo_planilla: ["Oferta solo en la planilla", "Confirmar si ofertó y marcarlo en el CRM"],
  oferta_solo_crm: ["Oferta solo en el CRM", "Confirmar si de verdad ofertó"],
  oferta_vacia: ["Oferta vacía", "Cargar si ofertó: sí o no"],
  asistio_solo_crm: ["Asistió solo en el CRM", "Confirmar si asistió"],
  asistio_solo_planilla: ["Asistió solo en la planilla", "Marcar la asistencia en el CRM"],
  closer_distinto: ["Closer distinto", "Decir quién tomó la llamada y corregir el responsable"],
  sin_closer: ["Sin closer", "Asignar el responsable"],
  solo_planilla: ["No está en el CRM", "Crear la cita o corregir el contacto"],
  sin_fecha: ["Sin próxima fecha", "Agendar el seguimiento o pasarlo a P1"],
  sin_cierre: ["Venta sin fecha de cierre", "Cargar la fecha de cierre"],
  sin_pago: ["Venta sin pago en Whop", "Mandar el comprobante o el medio de pago"],
  pago_rechazado: ["Pago rechazado en Whop", "Confirmar por dónde pagó"],
  cobrado_distinto: ["Cobrado distinto a Whop", "Corregir el monto cobrado"],
  reembolso: ["Reembolso", "Revisar si sigue contando como venta"],
  disputa: ["Pago en disputa", "Revisar si sigue contando como venta"],
};
const RES: Record<Persona["resultado"], [string, string]> = {
  asistio: ["Asistió", "cd-ok"], no_vino: ["No vino", "cd-mal"], reprogramada: ["Reprogramada", ""], sin_resultado: ["Sin cargar", "cd-falta"], solo_planilla: ["Solo planilla", "cd-falta"],
};
const GRUPO: Record<Seguimiento["grupo"], string> = { p5: "P5 y reservas", segunda: "Segunda llamada", p3: "P3", rescate: "Rescate socio" };
const POR_DIA = 12; // tope diario por closer: 1 hora a 5 minutos cada uno

const hoyChile = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const mas = (d: string, n: number) => iso(addDays(new Date(`${d}T12:00:00`), n));
const unicos = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "es"));
const Lead = ({ x }: { x: { contact_id: string | null; nombre: string } }) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{x.nombre}</a> : <>{x.nombre}</>; };
const Frac = ({ a, b }: { a: number; b: number }) => (b ? <>{pct(a / b)} <span className="muted">{a}/{b}</span></> : <>—</>);
const Lista = ({ label, value, onChange, opciones, todos }: { label: string; value: string; onChange: (v: string) => void; opciones: string[]; todos: string }) => (
  <label className="cd-filtro">{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">{todos}</option>{[...new Set(value ? [value, ...opciones] : opciones)].map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
);
function Copiar({ texto, children }: { texto: () => string; children: ReactNode }) {
  const [st, setSt] = useState<"" | "ok" | "no">("");
  return <button className="btn-filtros" onClick={() => navigator.clipboard.writeText(texto()).then(() => setSt("ok"), () => setSt("no")).finally(() => setTimeout(() => setSt(""), 1800))}>{st === "ok" ? "Copiado" : st === "no" ? "No se pudo copiar" : children}</button>;
}

type Periodo = "mes" | "ant" | "7" | "14" | "otro";
function rango(p: Periodo, desde: string, hasta: string): [string, string] {
  const h = hoyChile();
  if (p === "mes") return [`${h.slice(0, 8)}01`, h];
  if (p === "ant") { const fin = mas(`${h.slice(0, 8)}01`, -1); return [`${fin.slice(0, 8)}01`, fin]; }
  if (p === "otro") return desde <= hasta ? [desde, hasta] : [hasta, desde];
  return [mas(h, 1 - Number(p)), h];
}

export function ClosersDatos({ reloadKey, abrirDia }: { reloadKey: number; abrirDia: (d: string) => void }) {
  const [per, setPer] = useState<Periodo>("mes");
  const [desde, setDesde] = useState(() => `${hoyChile().slice(0, 8)}01`);
  const [hasta, setHasta] = useState(hoyChile);
  const [closer, setCloser] = useState("");
  const [fuente, setFuente] = useState("Ads"); // Ads por defecto: el dashboard se lee sin orgánico
  const [tier, setTier] = useState("");
  const tierDe = useTier();
  const [nicho, setNicho] = useState("");
  const [prob, setProb] = useState("");
  const [d, setD] = useState<Datos | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [from, to] = rango(per, desde, hasta);
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    rpcReintento<Datos>("com_closers_datos", { p_from: from, p_to: to }).then(({ data, error }) => { if (!vivo) return; setErr(error?.message ?? null); setD(data); setCargando(false); });
    return () => { vivo = false; };
  }, [from, to, reloadKey]);

  const pasa = (x: { fuente: string | null; contact_id: string | null }) => (!fuente || x.fuente === fuente || (x.fuente == null && fuente === "Ads")) && (!tier || tierDe(x.contact_id) === tier);
  const base = (d?.personas ?? []).filter((x) => pasa(x) && (!nicho || x.nicho === nicho));
  const ventasBase = nicho ? [] : (d?.ventas ?? []).filter(pasa);
  const mios = base.filter((x) => !closer || x.closer === closer);
  const ventas = ventasBase.filter((x) => !closer || x.closer === closer);
  const deCrm = (xs: Persona[]) => xs.filter((x) => x.resultado !== "solo_planilla");
  const res = (xs: Persona[], v: Venta[]) => {
    const c = deCrm(xs); const vino = c.filter((x) => x.vino).length;
    return { personas: c.length, vino, no: c.filter((x) => x.resultado === "no_vino").length, oferta: c.filter((x) => x.oferta).length, hoja: xs.filter((x) => x.h_oferta).length,
      cierres: v.length, cobrado: v.reduce((s, x) => s + Number(x.cobrado), 0), descal: c.filter((x) => x.vino && x.descalifico).length,
      sinFecha: xs.filter((x) => x.problemas.includes("sin_fecha")).length, mal: xs.filter((x) => x.problemas.some((k) => k !== "sin_fecha")).length + v.filter((x) => x.problemas.length).length };
  };
  const filas = unicos([...base.map((x) => x.closer), ...ventasBase.map((x) => x.closer)]).map((c) => ({ closer: c, ...res(base.filter((x) => x.closer === c), ventasBase.filter((x) => x.closer === c)) })).sort((a, b) => b.vino - a.vino);
  const t = res(mios, ventas);
  const todos = [...mios, ...ventas];
  const conteo = Object.keys(PROB).map((k) => [k, todos.filter((x) => x.problemas.includes(k)).length] as const).filter(([, n]) => n);
  const conProb = (xs: string[]) => (prob ? xs.includes(prob) : xs.length > 0);
  const tabla = mios.filter((x) => (prob ? conProb(x.problemas) : true));
  const mensaje = () => {
    const l = [`${closer || "Equipo"}: datos por corregir, llamadas del ${fecha(from)} al ${fecha(to)}`];
    for (const [k] of conteo) {
      if (prob && k !== prob) continue;
      l.push("", `*${PROB[k][0]}*: ${PROB[k][1].charAt(0).toLowerCase() + PROB[k][1].slice(1)}`);
      for (const x of todos.filter((y) => y.problemas.includes(k))) {
        const quien = k === "closer_distinto" && "closer_crm" in x ? ` (CRM: ${x.closer_crm}, planilla: ${x.closer_planilla})` : closer ? "" : ` (${x.closer})`;
        l.push(`- ${x.nombre}, ${fecha(x.dia)}${quien}`);
      }
    }
    return l.join("\n");
  };
  const chips = (ps: string[]) => (ps.length ? ps.map((k) => PROB[k]?.[0] ?? k).join(" · ") : "—");

  return (
    <>
      <div className="cd-filtros">
        <Seg label="Período" value={per} onChange={setPer} options={[["mes", "Este mes"], ["ant", "Mes pasado"], ["7", "7 días"], ["14", "14 días"], ["otro", "Elegir"]]} />
        {per === "otro" && <><input type="date" aria-label="Desde" value={desde} max={hoyChile()} onChange={(e) => e.target.value && setDesde(e.target.value)} /><input type="date" aria-label="Hasta" value={hasta} max={hoyChile()} onChange={(e) => e.target.value && setHasta(e.target.value)} /></>}
        <Lista label="Closer" value={closer} onChange={setCloser} opciones={unicos((d?.personas ?? []).map((x) => x.closer))} todos="Todos" />
        <Lista label="Origen" value={fuente} onChange={setFuente} opciones={unicos((d?.personas ?? []).map((x) => x.fuente))} todos="Todos" />
        <Lista label="Tier" value={tier} onChange={setTier} opciones={ORDEN} todos="Todos" />
        <Lista label="Nicho" value={nicho} onChange={setNicho} opciones={unicos((d?.personas ?? []).map((x) => x.nicho))} todos="Todos" />
      </div>
      {err && <p className="error">Error: {err}</p>}
      {!d ? <div className="vacio">{cargando ? "Cargando…" : "Sin acceso a esta sección."}</div> : <>
        <div className="kpis6" aria-busy={cargando}>
          <Kpi label="Personas citadas" value={num(t.personas)} sub={closer || "Todo el equipo"} />
          <Kpi label="Asistieron" value={num(t.vino)} sub={`${pct(t.vino + t.no ? t.vino / (t.vino + t.no) : null)} de las que tienen resultado`} />
          <Kpi label="Oferta" value={pct(t.vino ? t.oferta / t.vino : null)} sub={`${t.oferta} de ${t.vino} en el CRM · planilla ${t.hoja}`} />
          <Kpi label="Ventas" value={nicho ? "—" : num(t.cierres)} sub={nicho ? "No se separan por nicho" : `Cobrado ${money(t.cobrado)}`} />
          <Kpi label="Datos por corregir" value={num(t.mal)} sub="Personas y ventas" tone={t.mal ? "alerta" : ""} />
          <Kpi label="Sin próxima fecha" value={num(t.sinFecha)} sub="Asistieron y siguen abiertas" tone={t.sinFecha ? "alerta" : ""} />
        </div>
        <Panel titulo="Por closer" extra={<span className="muted">Al tocar un closer se filtra todo. Con menos de 20 asistencias no alcanza para comparar.</span>}>
          <Tabla rows={filas} porPagina={15} onRow={(x) => setCloser((c) => (c === x.closer ? "" : x.closer))} rowCls={(x) => (x.closer === closer ? "sel" : "")} cols={[
            { k: "c", label: "Closer", align: "l", get: (x) => <b>{x.closer}</b> },
            { k: "p", label: "Personas", get: (x) => num(x.personas) },
            { k: "a", label: "Asistencia", get: (x) => <Frac a={x.vino} b={x.vino + x.no} /> },
            { k: "o", label: "Oferta CRM", get: (x) => <Frac a={x.oferta} b={x.vino} /> },
            { k: "h", label: "Ofertas en planilla", get: (x) => <span className={x.hoja > x.oferta ? "cd-falta" : ""}>{num(x.hoja)}</span> },
            { k: "d", label: "Descalificó", get: (x) => num(x.descal) },
            { k: "v", label: "Ventas", get: (x) => (nicho ? "—" : num(x.cierres)) },
            { k: "$", label: "Cobrado", get: (x) => (nicho ? "—" : money(x.cobrado)) },
            { k: "f", label: "Sin próxima fecha", get: (x) => num(x.sinFecha) },
            { k: "m", label: "Por corregir", get: (x) => <span className={x.mal ? "cd-falta" : ""}>{num(x.mal)}</span> },
          ]} />
        </Panel>
        <Panel titulo="Qué hay que corregir" extra={conteo.length ? <Copiar texto={mensaje}>Copiar mensaje para {closer || "el equipo"}</Copiar> : undefined}>
          {conteo.length ? <>
            <div className="cd-chips">{conteo.map(([k, n]) => <button key={k} className={`btn-filtros ${prob === k ? "on" : ""}`} aria-pressed={prob === k} onClick={() => setProb(prob === k ? "" : k)}>{PROB[k][0]} {n}</button>)}</div>
            <p className="nota">{prob ? `${PROB[prob][1]}.` : `La planilla de closers se cortó el ${fecha(d.hoja_hasta)}. Lo posterior solo se compara con el CRM.`}</p>
          </> : <p className="nota">Nada por corregir con estos filtros.</p>}
        </Panel>
        <Panel titulo={prob ? `Personas: ${PROB[prob][0].toLowerCase()}` : "Persona por persona"} extra={<span className="muted">Al tocar una fila se abre ese día para cargarla</span>}>
          <Tabla rows={tabla} porPagina={20} csv="closers-y-datos" buscar={(x) => `${x.nombre} ${x.closer} ${x.nicho ?? ""} ${x.objecion ?? ""}`} onRow={(x) => abrirDia(x.dia)} cols={[
            { k: "d", label: "Día", align: "l", get: (x) => fecha(x.dia) },
            { k: "n", label: "Lead", align: "l", get: (x) => <Lead x={x} />, csv: (x) => x.nombre },
            { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
            { k: "p", label: "Tier", get: (x) => <TierDe id={x.contact_id} />, csv: (x) => tierDe(x.contact_id) },
            { k: "r", label: "Resultado", get: (x) => <span className={RES[x.resultado][1]}>{RES[x.resultado][0]}</span>, csv: (x) => RES[x.resultado][0] },
            { k: "o", label: "Oferta CRM", get: (x) => (x.vino ? (x.oferta ? "Sí" : "No") : "—") },
            { k: "h", label: "Oferta planilla", get: (x) => (x.h_oferta == null ? "—" : x.h_oferta ? "Sí" : "No") },
            { k: "e", label: "Etapa", align: "l", get: (x) => x.etapa ?? "—" },
            { k: "x", label: "Objeción", align: "l", cls: () => "cd-obj", get: (x) => x.objecion ?? "—" },
            { k: "m", label: "Qué corregir", align: "l", cls: () => "cd-obj", get: (x) => chips(x.problemas) },
          ]} />
        </Panel>
        {!nicho && <Panel titulo="Ventas contra pagos" extra={<span className="muted">Whop se controla desde el 28/11</span>}>
          <Tabla rows={ventas.filter((x) => (prob ? conProb(x.problemas) : true))} porPagina={15} vacio="Sin ventas con estos filtros" cols={[
            { k: "d", label: "Día", align: "l", get: (x) => fecha(x.dia) },
            { k: "n", label: "Cliente", align: "l", get: (x) => <Lead x={x} /> },
            { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
            { k: "f", label: "Origen", get: (x) => x.fuente ?? "—" },
            { k: "v", label: "Vendido", get: (x) => money(Number(x.vendido)) },
            { k: "o", label: "Cobrado CRM", get: (x) => money(Number(x.cobrado)) },
            { k: "w", label: "Pagado en Whop", get: (x) => (x.pagado == null ? "—" : money(Number(x.pagado))) },
            { k: "m", label: "Qué corregir", align: "l", cls: () => "cd-obj", get: (x) => chips(x.problemas) },
          ]} />
        </Panel>}
      </>}
    </>
  );
}

export function Seguimientos({ reloadKey }: { reloadKey: number }) {
  const tierDe = useTier();
  const [d, setD] = useState<{ hoy: string; filas: Seguimiento[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [closer, setCloser] = useState("");
  const [ver, setVer] = useState<"hoy" | "todo" | "socio" | Seguimiento["grupo"]>("hoy");
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    rpcReintento<{ hoy: string; filas: Seguimiento[] }>("com_seguimientos", {}).then(({ data, error }) => { if (!vivo) return; setErr(error?.message ?? null); setD(data); setCargando(false); });
    return () => { vivo = false; };
  }, [reloadKey]);
  // Orden del día: vence hoy o ya venció → P5 → socio → segunda llamada → P3. Quien tiene fecha futura no aparece hasta ese día.
  const { cola, hoyDe } = useMemo(() => {
    const hoy = d?.hoy ?? ""; const vence = (x: Seguimiento) => !!x.proxima && x.proxima <= hoy;
    const peso = (x: Seguimiento) => (vence(x) ? 0 : x.grupo === "p5" ? 1 : x.socio ? 2 : x.grupo === "segunda" ? 3 : 4);
    const c = [...(d?.filas ?? [])].sort((a, b) => peso(a) - peso(b) || (a.dias ?? 999) - (b.dias ?? 999));
    const cuenta: Record<string, number> = {}; const s = new Set<string>();
    for (const x of c) if (!x.proxima || vence(x)) { cuenta[x.closer] = (cuenta[x.closer] ?? 0) + 1; if (cuenta[x.closer] <= POR_DIA) s.add(x.id); }
    return { cola: c, hoyDe: s };
  }, [d]);
  const conFecha = (x: Seguimiento) => !!x.proxima && x.proxima >= (d?.hoy ?? "");
  const res = (xs: Seguimiento[]) => ({ n: xs.length, p5: xs.filter((x) => x.grupo === "p5").length, segunda: xs.filter((x) => x.grupo === "segunda").length, p3: xs.filter((x) => x.grupo === "p3").length, rescate: xs.filter((x) => x.grupo === "rescate").length,
    socio: xs.filter((x) => x.socio).length, fecha: xs.filter(conFecha).length, viejas: xs.filter((x) => (x.dias ?? 0) > 14).length, hoy: xs.filter((x) => hoyDe.has(x.id)).length });
  const mios = cola.filter((x) => !closer || x.closer === closer);
  const t = res(mios);
  const filas = unicos(cola.map((x) => x.closer)).map((c) => ({ closer: c, ...res(cola.filter((x) => x.closer === c)) })).sort((a, b) => b.n - a.n);
  const vis = mios.filter((x) => (ver === "hoy" ? hoyDe.has(x.id) : ver === "todo" ? true : ver === "socio" ? x.socio : x.grupo === ver));
  const mensaje = () => [`*Seguimientos de ${closer || "todo el equipo"}* (${vis.length})`, "Cada uno termina con próxima fecha en el CRM.", "", ...vis.map((x, i) => `${i + 1}. ${x.nombre}${closer ? "" : ` (${x.closer})`}: ${GRUPO[x.grupo]}${x.socio ? ", falta el socio o la pareja" : ""}${x.ultima ? `, última llamada ${fecha(x.ultima)}` : ""}`)].join("\n");
  if (err) return <p className="error">Error: {err}</p>;
  if (!d) return <div className="vacio">{cargando ? "Cargando…" : "Sin acceso a esta sección."}</div>;
  return (
    <>
      <div className="kpis6" aria-busy={cargando}>
        <Kpi label="Seguimientos abiertos" value={num(t.n)} sub={closer || "Todo el equipo"} />
        <Kpi label="Con próxima fecha" value={num(t.fecha)} sub={`${pct(t.n ? t.fecha / t.n : null)} del total`} tone={t.fecha < t.n ? "alerta" : ""} />
        <Kpi label="P5 y reservas" value={num(t.p5)} sub="Todos los días" onClick={() => setVer("p5")} />
        <Kpi label="Segunda llamada" value={num(t.segunda)} sub="Agendar en 7 días o menos" onClick={() => setVer("segunda")} />
        <Kpi label="Falta el socio o la pareja" value={num(t.socio)} sub={`${t.rescate} pasadas a P1`} onClick={() => setVer("socio")} />
        <Kpi label="Más de 14 días sin moverse" value={num(t.viejas)} sub="Sin cambio de etapa" tone={t.viejas ? "alerta" : ""} />
      </div>
      <Panel titulo="Por closer" extra={<span className="muted">Al tocar un closer se filtra la lista</span>}>
        <Tabla rows={filas} porPagina={15} onRow={(x) => setCloser((c) => (c === x.closer ? "" : x.closer))} rowCls={(x) => (x.closer === closer ? "sel" : "")} cols={[
          { k: "c", label: "Closer", align: "l", get: (x) => <b>{x.closer}</b> },
          { k: "h", label: "Para hoy", get: (x) => <b>{num(x.hoy)}</b> },
          { k: "n", label: "Abiertos", get: (x) => num(x.n) },
          { k: "5", label: "P5 y reservas", get: (x) => num(x.p5) },
          { k: "2", label: "Segunda llamada", get: (x) => num(x.segunda) },
          { k: "3", label: "P3", get: (x) => num(x.p3) },
          { k: "s", label: "Socio o pareja", get: (x) => num(x.socio) },
          { k: "f", label: "Con fecha", get: (x) => <span className={x.fecha ? "" : "cd-mal"}>{num(x.fecha)}</span> },
          { k: "v", label: "Más de 14 días", get: (x) => num(x.viejas) },
        ]} />
      </Panel>
      <Panel titulo={closer ? `Lista de ${closer}` : "Lista del equipo"} extra={<Copiar texto={mensaje}>Copiar lista</Copiar>}>
        <div className="cd-filtros">
          <Seg label="Qué ver" value={ver} onChange={setVer} options={[["hoy", "Para hoy"], ["p5", "P5"], ["segunda", "Segunda llamada"], ["p3", "P3"], ["socio", "Socio o pareja"], ["todo", "Todos"]]} />
          <Lista label="Closer" value={closer} onChange={setCloser} opciones={unicos(cola.map((x) => x.closer))} todos="Todos" />
        </div>
        <p className="nota">{ver === "hoy" ? `Hasta ${POR_DIA} por closer: primero lo que vence, después P5, socio, segunda llamada y P3. Al cargar la próxima fecha en el CRM, el lead sale de la lista hasta ese día.` : "El lead con próxima fecha cargada sale de «Para hoy» hasta ese día."}</p>
        <Tabla rows={vis} porPagina={25} csv="seguimientos" buscar={(x) => `${x.nombre} ${x.closer} ${x.telefono ?? ""} ${x.objecion ?? ""}`} vacio="Nada con estos filtros" cols={[
          { k: "n", label: "Lead", align: "l", get: (x) => <Lead x={x} />, csv: (x) => x.nombre },
          { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
          { k: "g", label: "Fase", align: "l", get: (x) => GRUPO[x.grupo] },
          { k: "p", label: "Tier", get: (x) => <TierDe id={x.contact_id} />, csv: (x) => tierDe(x.contact_id) },
          { k: "o", label: "Le ofertaron", get: (x) => (x.oferta ? "Sí" : "No figura") },
          { k: "u", label: "Última llamada", get: (x) => fecha(x.ultima) },
          { k: "d", label: "Días sin moverse", get: (x) => (x.dias == null ? "—" : num(x.dias)) },
          { k: "f", label: "Próxima fecha", get: (x) => (x.proxima ? <span className={conFecha(x) ? "" : "cd-mal"}>{fecha(x.proxima)}{conFecha(x) ? "" : " vencida"}</span> : <span className="cd-falta">Sin fecha</span>), csv: (x) => x.proxima },
          { k: "x", label: "Objeción", align: "l", cls: () => "cd-obj", get: (x) => x.objecion ?? "Sin cargar" },
          { k: "w", label: "WhatsApp", get: (x) => { const n = (x.telefono ?? "").replace(/\D/g, ""); return n ? <a href={`https://wa.me/${n}`} target="_blank" rel="noreferrer">Abrir</a> : "—"; }, csv: (x) => x.telefono },
        ]} />
      </Panel>
    </>
  );
}

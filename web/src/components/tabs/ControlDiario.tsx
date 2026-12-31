// 28-12-2026 (Agustín): control comercial DIARIO, llamada por llamada y por closer. Un día a la vez, con los últimos 7 días al lado.
// Fuente: RPC control_diario(p_dia), calculada en vivo. Las alarmas usan 7 días: con pocas llamadas, un solo día engaña.
import { useCallback, useEffect, useMemo, useState } from "react";
import { rpcReintento } from "../../lib/supabase";
import { addDays, iso } from "../../lib/format";
import { PLAN, agendasAds, parteDelMes, type DatosOferta } from "../../lib/oferta";
import { TierDe, Kpi, Panel, Seg, Tabla, dec, ghlContacto, money, num, pct } from "../ui";
import { Candidatos, FormAgenda, FormLlamada, META, MiCorreccion, PorOrigen, Revisar, UnoAUno, useGestion } from "./Gestion";
import { ClosersDatos, Seguimientos } from "./ClosersDatos";
import { Grabaciones, type DatosGrabaciones } from "./Grabaciones";
import { MetasMes } from "./MetasMes";
import type { DashDatos } from "../../lib/metricas";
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
const corto = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es", { weekday: "short", day: "numeric" });
const hoyChile = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const Lead = ({ x }: { x: { contact_id: string; nombre: string } }) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre || "—"}</a> : <>{x.nombre || "—"}</>; };
const Frac = ({ a, b, meta }: { a: number; b: number; meta?: number }) => {
  const v = r(a, b);
  return <span className={meta != null && v != null ? (v >= meta ? "cd-ok" : "cd-mal") : ""}>{b ? <>{pct(v)} <span className="muted">{a}/{b}</span></> : "—"}</span>;
};

type Vista = "dia" | "grabaciones" | "closers" | "seguimientos" | "protocolos" | "revisar" | "uno" | "origen" | "candidatos";
const VISTAS: [Vista, string][] = [["dia", "El día"], ["grabaciones", "Grabaciones"], ["closers", "Closers y datos"], ["seguimientos", "Seguimientos"], ["protocolos", "Cómo levantar cada métrica"], ["revisar", "Revisar llamadas"], ["uno", "1 a 1"], ["origen", "Anuncios y objeciones"], ["candidatos", "Candidatos"]];

export function ControlDiario({ reloadKey: rk, o, datos, alCargar }: { reloadKey: number; o: DatosOferta | null; datos: DashDatos | null; alCargar: () => void }) {
  const [vista, setVista] = useState<Vista>(() => { const v = new URLSearchParams(location.search).get("vista"); return VISTAS.find(([k]) => k === v)?.[0] ?? "dia"; });
  const [n, setN] = useState(0);
  const [carga, setCarga] = useState<Llamada | null>(null);
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [prot, setProt] = useState<string | null>(() => new URLSearchParams(location.search).get("metrica"));
  const reloadKey = rk + n * 1000;
  const [dia, setDia] = useState(() => new URLSearchParams(location.search).get("dia") || hoyChile());
  const [d, setD] = useState<Datos | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [tramo, setTramo] = useState<"dia" | "sem">("dia");
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    rpcReintento<Datos>("control_diario", { p_dia: dia }).then(({ data, error }) => {
      if (!vivo) return;
      setErr(error?.message ?? null);
      setD(data);
      setCargando(false);
    });
    return () => { vivo = false; };
  }, [dia, reloadKey]);
  useEffect(() => { // el enlace guarda la vista y el día para poder abrirlos desde el calendario
    const q = new URLSearchParams(location.search);
    q.set("vista", vista);
    if (dia === hoyChile()) q.delete("dia"); else q.set("dia", dia);
    if (vista !== "uno") q.delete("persona");
    if (prot) q.set("metrica", prot); else q.delete("metrica");
    history.replaceState(null, "", `${location.pathname}?${q}`);
  }, [vista, dia, prot]);
  const [grab, setGrab] = useState<Record<string, string>>({}); // cita → video de Fathom
  useEffect(() => {
    let vivo = true;
    rpcReintento<DatosGrabaciones>("com_grabaciones", { p_from: dia, p_to: dia }).then(({ data }) => { if (vivo) setGrab(Object.fromEntries((data?.grabaciones ?? []).filter((x) => x.cita_id && x.share_url).map((x) => [x.cita_id!, x.share_url!]))); });
    return () => { vivo = false; };
  }, [dia, reloadKey]);
  const { g, recargar: rg } = useGestion(dia, reloadKey);
  const recargar = useCallback(() => { setN((x) => x + 1); rg(); alCargar(); }, [rg, alCargar]);
  const manager = d?.rol === "manager", setter = d?.rol === "setter";

  const de = (t: Tramo["tramo"], c: string) => d?.tramos.find((x) => x.tramo === t && x.clave === c) ?? { tramo: t, clave: c, ...VACIO };
  const hoy = de("dia", "Total"), sem = de("sem", "Total");
  const closers = useMemo(() => (d?.tramos ?? []).filter((x) => x.tramo === tramo && x.clave !== "Total").sort((a, b) => b.citas + b.por_venir - (a.citas + a.por_venir)), [d, tramo]);
  const serie = useMemo(() => Array.from({ length: 14 }, (_, i) => iso(addDays(new Date(`${dia}T12:00:00`), -i))).map((k) => (d?.tramos.find((x) => x.tramo === "serie" && x.clave === k) ?? { tramo: "serie" as const, clave: k, ...VACIO })), [d, dia]);
  const sinCargar = (d?.pendientes ?? []).filter((p) => p.falta === "Resultado");
  const vivas = (d?.agendas ?? []).filter((a) => !a.cancelada);
  const medidas = vivas.filter((a) => a.minutos != null);
  const aTiempo = medidas.filter((a) => a.minutos! <= META.minutos).length;
  const hojaVieja = d ? !d.sync_hoja || +new Date(d.ahora) - +new Date(d.sync_hoja) > 36e5 * 24 : false;

  // Qué se rompió, en el orden en que se ataca: primero si el dato es confiable; después, la cadena de punta a punta.
  // Agendas del nicho en el mes contra el plan (metas_mes). Enero sube por semana, no parejo.
  const nicho = useMemo(() => {
    const m = o?.metas.find((x) => x.mes.slice(0, 7) === dia.slice(0, 7)) ?? null;
    return { van: agendasAds(o, `${dia.slice(0, 8)}01`, dia), meta: m?.agendas ?? null, toca: m ? Math.floor(m.agendas * parteDelMes(dia.slice(0, 7), +dia.slice(8))) : null };
  }, [o, dia]);
  const metricas = useMemo(() => (d ? medir(d, g, dia, nicho) : []), [d, g, dia, nicho]);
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

  const mover = (n: number) => setDia((x) => iso(addDays(new Date(`${x}T12:00:00`), n)));
  const esHoy = dia >= hoyChile();
  return (
    <div className="tab-col cd" aria-busy={cargando}>
      <div className="cd-cab">
        <button className="btn-filtros" onClick={() => mover(-1)} aria-label="Día anterior">‹</button>
        <h1>{largo(dia)}</h1>
        <button className="btn-filtros" onClick={() => mover(1)} disabled={esHoy} aria-label="Día siguiente">›</button>
        {!esHoy && <button className="link" onClick={() => setDia(hoyChile())}>Ir a hoy</button>}
        <input type="date" value={dia} min="2026-10-15" max={hoyChile()} onChange={(e) => e.target.value && setDia(e.target.value)} aria-label="Elegir día" />
        <span className="muted">{cargando ? "Cargando…" : `Hora de Chile · GHL al ${diaHora(d?.sync_ghl ?? null)}`}</span>
      </div>
      {err && <p className="error">Error: {err}</p>}
      {manager && <Seg label="Vista" className="seg-grande" value={vista} onChange={setVista} options={VISTAS} />}
      {!d ? (!cargando && !err && <div className="vacio">Sin acceso a esta sección.</div>)
        : manager && vista !== "dia" ? (vista === "grabaciones" ? <Grabaciones dia={dia} reloadKey={reloadKey} /> : vista === "closers" ? <ClosersDatos reloadKey={reloadKey} abrirDia={(x) => { setDia(x); setVista("dia"); }} /> : vista === "seguimientos" ? <Seguimientos reloadKey={reloadKey} /> : vista === "protocolos" ? <>{rompiendo}<Protocolos metricas={metricas} abrir={setProt} /></> : vista === "origen" ? <PorOrigen dia={dia} reloadKey={reloadKey} /> : !g ? <div className="vacio">Cargando…</div>
          : vista === "revisar" ? <Revisar g={g} recargar={recargar} /> : vista === "uno" ? <UnoAUno d={d} g={g} dia={dia} recargar={recargar} /> : <Candidatos g={g} recargar={recargar} />)
        : <>
        {!manager && g && <MiCorreccion g={g} />}
        {!setter && <div className="kpis6">
          <Kpi label="Llamadas del día" value={num(hoy.citas + hoy.por_venir)} sub={`${hoy.por_venir} por venir · ${d.canceladas} canceladas`} />
          <Kpi label="Asistencia" value={pct(r(hoy.asistio, conResultado(hoy)))} sub={`${hoy.asistio} de ${conResultado(hoy)} · 7 días ${pct(r(sem.asistio, conResultado(sem)))}`} onClick={() => setProt("asistencia")} />
          <Kpi label="Oferta" value={pct(r(hoy.oferta, hoy.asistio - hoy.oferta_sin_dato))} sub={`${hoy.oferta} de ${hoy.asistio} · 7 días ${pct(r(sem.oferta, sem.asistio - sem.oferta_sin_dato))}`} onClick={() => setProt("oferta")} />
          <Kpi label="Ventas del día" value={num(d.ventas.n)} sub={`Cobrado ${money(Number(d.ventas.cobrado))} · vendido ${money(Number(d.ventas.vendido))}`} onClick={() => setProt("cierre")} />
          <Kpi label="Sin resultado" value={num(hoy.sin_resultado)} sub={`${sinCargar.length} en 14 días`} tone={hoy.sin_resultado ? "alerta" : ""} onClick={() => setProt("sin_resultado")} />
          <Kpi label="Agendas nuevas" value={num(vivas.length)} sub={medidas.length ? `${aTiempo} de ${medidas.length} contactadas en ${META.minutos} min` : "Contacto de Laura: sin registro"} onClick={() => setProt("contacto")} />
        </div>}

        {manager && datos && <MetasMes d={datos} o={o} dia={dia} vendidoMeta={vendidoMeta} abrir={setProt} />}

        {!setter && <Panel titulo="Llamada por llamada" extra={<span className="muted">Toca una llamada para cargarla</span>}>
          <Tabla rows={d.llamadas} porPagina={25} onRow={setCarga} vacio="Sin llamadas este día" cols={[
            { k: "h", label: "Hora", align: "l", get: (x) => hora(x.inicio) },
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

        {manager && <Panel titulo="Por closer" extra={<Seg label="Tramo" value={tramo} onChange={setTramo} options={[["dia", "Este día"], ["sem", "7 días"]] as const} />}>
          <Tabla rows={closers} porPagina={12} vacio="Sin llamadas" cols={[
            { k: "c", label: "Closer", align: "l", get: (x) => x.clave },
            { k: "l", label: "Llamadas", get: (x) => num(x.citas + x.por_venir) },
            { k: "a", label: "Asistencia", get: (x) => <Frac a={x.asistio} b={conResultado(x)} meta={tramo === "sem" ? META.asistencia : undefined} /> },
            { k: "o", label: "Oferta", get: (x) => <Frac a={x.oferta} b={x.asistio - x.oferta_sin_dato} meta={tramo === "sem" ? META.oferta : undefined} /> },
            { k: "x", label: "Cierres", get: (x) => num(x.cierres) },
            { k: "s", label: "Sin resultado", get: (x) => <span className={x.sin_resultado ? "cd-falta" : ""}>{num(x.sin_resultado)}</span> },
            { k: "f", label: "Sin próxima fecha", get: (x) => <span className={x.sin_fecha ? "cd-mal" : ""}>{num(x.sin_fecha)}</span> },
          ]} />
          <p className="nota">Sirve para corregir llamadas. Para comparar closers entre sí, esperar a 20 asistencias de cada uno.</p>
        </Panel>}

        {!setter && <div className="fila2 cd-fila">
          <Panel titulo="Últimos 14 días">
            <Tabla rows={serie} porPagina={14} cols={[
              { k: "d", label: "Día", align: "l", get: (x) => <button className="link" onClick={() => setDia(x.clave)}>{corto(x.clave)}</button> },
              { k: "l", label: "Llamadas", get: (x) => num(x.citas + x.por_venir) },
              { k: "a", label: "Asistencia", get: (x) => <Frac a={x.asistio} b={conResultado(x)} /> },
              { k: "o", label: "Oferta", get: (x) => <Frac a={x.oferta} b={x.asistio - x.oferta_sin_dato} /> },
              { k: "x", label: "Cierres", get: (x) => num(x.cierres) },
              { k: "s", label: "Sin cargar", get: (x) => <span className={x.sin_resultado ? "cd-falta" : ""}>{num(x.sin_resultado)}</span> },
            ]} />
          </Panel>
          <Panel titulo={`Pendientes de los closers · ${d.pendientes.length}`} extra={<span className="muted">Últimos 14 días</span>}>
            <Tabla rows={d.pendientes} porPagina={13} onRow={(x) => setDia(new Date(x.inicio).toLocaleDateString("en-CA", { timeZone: TZ }))} buscar={(x) => `${x.nombre} ${x.closer} ${x.falta}`} vacio="Nada pendiente" cols={[
              { k: "f", label: "Llamada", align: "l", get: (x) => diaHora(x.inicio) },
              { k: "n", label: "Lead", align: "l", get: (x) => <Lead x={x} /> },
              { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
              { k: "p", label: "Tier", align: "l", get: (x) => <TierDe id={x.contact_id} /> },
              { k: "q", label: "Falta", get: (x) => <span className={x.falta === "Resultado" ? "cd-falta" : "cd-mal"}>{x.falta}</span> },
            ]} />
          </Panel>
        </div>}

        <Panel titulo="Agendas nuevas del día" extra={<span className="muted">{vivas.filter((a) => new Date(a.llamada).toLocaleDateString("en-CA", { timeZone: TZ }) === dia).length} de {vivas.length} para el mismo día · {manager || setter ? "toca una para cargar el contacto" : "calificadas"}</span>}>
          <Tabla rows={d.agendas} porPagina={15} onRow={manager || setter ? setAgenda : undefined} vacio="Sin agendas calificadas nuevas" cols={[
            { k: "h", label: "Entró", align: "l", get: (x) => hora(x.creada) },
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
        {carga && <FormLlamada x={carga} plan={o?.cargas.find((c) => c.id === carga.id)?.plan ?? null} onClose={() => setCarga(null)} alGuardar={recargar} />}
        {agenda && <FormAgenda x={agenda} onClose={() => setAgenda(null)} alGuardar={recargar} />}
      </>}
      {prot && d && <FichaProtocolo clave={prot} m={metricas.find((x) => x.clave === prot)} onClose={cerrarProt} />}
    </div>
  );
}

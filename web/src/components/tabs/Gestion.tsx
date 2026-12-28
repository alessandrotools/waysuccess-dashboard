// 28-12-2026 (Agustín): la gestión comercial vive en el dashboard, sin planillas. Carga por llamada, revisión con puntaje, 1 a 1, mes, anuncios y candidatos.
// Escribe solo por la RPC com_guardar (cada rol, lo suyo). No escribe en GHL.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { rpcReintento, supabase } from "../../lib/supabase";
import { ChipProd, Kpi, Panel, Seg, Tabla, dec, money, num, pct } from "../ui";
import type { Agenda, Datos, Llamada, Tramo } from "./ControlDiario";

export const EQUIPO = ["Luca", "Carlos", "Natalia"];
export const META = { asistencia: 0.7, oferta: 0.9, cierre: 0.15, minutos: 5, alarma: 10 }; // playbook final 28-12
const TZ = "America/Santiago";
export const MOMENTOS = ["Agenda clara y promesa de tiempo", "Preguntó quién decide", "Tres situaciones y «¿Por qué?»", "Sus números y su CPM", "Instagram y visitas de 30 días en vivo", "Caso parecido, mostrado",
  "«¿Vendes más o vendes lo mismo?»", "Su parte antes del precio y garantía", "Nota de 8, precio y silencio", "Pago o próxima fecha en voz alta"];
const OBJECIONES = ["Capacidad de pago", "Tengo que pensarlo", "Caro", "Socio/Pareja", "Confianza en la empresa", "No le vio el valor", "Querer hacerlo después", "Malas experiencias", "Contrato", "Estoy viendo otras opciones", "Se queda como está", "No califica", "Otra"];

interface Revision { cita_id: string; closer: string; nombre: string; llamada_at: string; momentos: (number | null)[]; minuto: string | null; dijo: string | null; correcta: string | null; hizo_bien: string | null; promesa_de_mas: boolean | null; practicado: boolean; para_dia: string | null }
interface Uno { persona: string; semana: string; numero: string | null; conducta: string | null; compromiso: string | null; vence: string | null; compromiso_agus: string | null; cumplido: boolean | null }
interface Candidato { id?: number; nombre: string; puesto: string; etapa: string; entrevista: string | null; cierra: string | null; ultima_perdida: string | null; coacheable: number | null; decision: string | null }
interface Metas { mes: string; meta_usd: number; precio: number; clientes: number; agendas: number; asistencia: number; oferta: number; cierre_min: number; cierre_plan: number }
export interface DatosGestion { revisiones: Revision[]; uno: Uno[]; candidatos: Candidato[]; metas: Metas | null; llamadas: Llamada[]; agendas: Agenda[] }

const diaDe = (s: string) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
const fh = (s: string) => new Date(s).toLocaleString("es", { timeZone: TZ, day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const dm = (s: string | null) => (s ? `${+s.slice(8, 10)}/${+s.slice(5, 7)}` : "—");
const r = (a: number, b: number) => (b > 0 ? a / b : null);
const puntaje = (m: (number | null)[]) => { const v = (m ?? []).filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / (v.length * 2) : null; };
const lunes = (d: string) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toLocaleDateString("en-CA"); };
const NOMBRE: Record<string, string> = { "Querer hacerlo despues": "Querer hacerlo después", "Malas Experiencias": "Malas experiencias", "Confianza en el vehiculo": "Confianza en el vehículo", "No tomo decisiones en calietne": "No decide en caliente" }; // textos de la planilla vieja
const nom = (o: string) => NOMBRE[o] ?? o;
const numero = (s: string) => { const n = Number(s.replace(/[^\d]/g, "")); return s.trim() === "" || !isFinite(n) ? null : n; };

export function useGestion(dia: string, reloadKey: number) {
  const [g, setG] = useState<DatosGestion | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    rpcReintento<DatosGestion>("com_gestion", { p_dia: dia }).then(({ data }) => { if (vivo && data) setG(data); });
    return () => { vivo = false; };
  }, [dia, reloadKey, n]);
  return { g, recargar: useCallback(() => setN((x) => x + 1), []) };
}
async function guardar(tipo: string, d: Record<string, unknown>) {
  const { error } = await supabase.rpc("com_guardar", { p_tipo: tipo, d });
  return error ? (/check constraint/.test(error.message) ? "Hay un dato con formato inválido. El enlace tiene que empezar con https://" : error.message) : null;
}

// ───────── Piezas de formulario ─────────
const Campo = ({ t, children, ancho }: { t: ReactNode; children: ReactNode; ancho?: boolean }) => <div className={`cf-campo ${ancho ? "ancho" : ""}`}><span>{t}</span>{children}</div>;
const SiNo = ({ v, set, label }: { v: boolean | null; set: (x: boolean) => void; label: string }) => <Seg label={label} value={v == null ? "" : v ? "si" : "no"} onChange={(x) => set(x === "si")} options={[["si", "Sí"], ["no", "No"]] as const} />;
function Cajon({ titulo, sub, onClose, onSave, children }: { titulo: string; sub?: ReactNode; onClose: () => void; onSave: () => Promise<string | null>; children: ReactNode }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const enviar = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const x = await onSave(); setBusy(false); setErr(x); if (!x) onClose(); };
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="drawer cf" onSubmit={enviar} role="dialog" aria-label={titulo}>
        <header><div><h2>{titulo}</h2>{sub && <p className="muted">{sub}</p>}</div><button type="button" className="link" onClick={onClose}>Cerrar</button></header>
        {children}
        {err && <p className="error">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
      </form>
    </div>
  );
}

// ───────── Closer: los datos de cada llamada ─────────
export function FormLlamada({ x, onClose, alGuardar }: { x: Llamada; onClose: () => void; alGuardar: () => void }) {
  const [f, setF] = useState({
    vino: x.vino_cargado ?? (["asistio", "no_vino", "reprogramada"].includes(x.resultado) ? x.resultado : ""), minuto: x.minuto_precio?.toString() ?? "", oferta: x.oferta_cargada ?? x.oferta, pidio: x.pidio_pago,
    objecion: x.objecion_cargada ?? "", frase: x.frase ?? "", proxima: x.proxima_cargada ?? "", cobrado: x.cobrado?.toString() ?? "", grabacion: x.grabacion ?? "",
  });
  const vino = f.vino === "asistio";
  return (
    <Cajon titulo={x.nombre || "Llamada"} sub={`${x.closer} · ${fh(x.inicio)} · ${x.producto}`} onClose={onClose} onSave={async () => {
      if (!f.vino) return "Marcá si vino o no.";
      const e = await guardar("llamada", { cita_id: x.id, vino: f.vino, minuto_precio: vino ? numero(f.minuto) : null, oferta: vino ? f.oferta : null, pidio_pago: vino ? f.pidio : null, objecion: vino ? f.objecion : null, frase: vino ? f.frase : null,
        proxima: f.proxima || null, cobrado: vino ? numero(f.cobrado) : null, grabacion: vino ? f.grabacion.trim() : null });
      if (!e) alGuardar();
      return e;
    }}>
      <Campo t="¿Vino?" ancho><Seg label="Vino" value={f.vino} onChange={(v) => setF({ ...f, vino: v })} options={[["asistio", "Vino"], ["no_vino", "No vino"], ["reprogramada", "Reprogramó"]] as const} /></Campo>
      {vino && <>
        <Campo t="¿Recibió la oferta?"><SiNo label="Oferta" v={f.oferta} set={(v) => setF({ ...f, oferta: v })} /></Campo>
        <Campo t="Minuto en que dijiste el precio"><input inputMode="numeric" value={f.minuto} onChange={(e) => setF({ ...f, minuto: e.target.value })} placeholder="Ej.: 32" /></Campo>
        <Campo t="¿Pediste el pago en la llamada?"><SiNo label="Pago" v={f.pidio} set={(v) => setF({ ...f, pidio: v })} /></Campo>
        <Campo t="Cobrado en US$"><input inputMode="numeric" value={f.cobrado} onChange={(e) => setF({ ...f, cobrado: e.target.value })} placeholder="0 si no pagó" /></Campo>
        <Campo t="Objeción principal" ancho><select value={f.objecion} onChange={(e) => setF({ ...f, objecion: e.target.value })}><option value="">Elegir</option>{OBJECIONES.map((o) => <option key={o}>{o}</option>)}</select></Campo>
        <Campo t="Qué dijo, con sus palabras" ancho><textarea rows={2} value={f.frase} onChange={(e) => setF({ ...f, frase: e.target.value })} /></Campo>
        <Campo t="Enlace de la grabación" ancho><input type="url" value={f.grabacion} onChange={(e) => setF({ ...f, grabacion: e.target.value })} placeholder="https://" /></Campo>
      </>}
      <Campo t="Próxima fecha acordada" ancho><input type="date" value={f.proxima} onChange={(e) => setF({ ...f, proxima: e.target.value })} /></Campo>
    </Cajon>
  );
}

// ───────── Laura: cada agenda nueva ─────────
export function FormAgenda({ x, onClose, alGuardar }: { x: Agenda; onClose: () => void; alGuardar: () => void }) {
  const [f, setF] = useState({ minutos: x.minutos != null ? String(Math.round(x.minutos)) : "", confirmo: x.confirmo, decide: x.decide ?? "", nota: x.nota ?? "" });
  return (
    <Cajon titulo={x.nombre || "Agenda"} sub={`Entró ${fh(x.creada)} · llamada ${fh(x.llamada)} con ${x.closer}`} onClose={onClose} onSave={async () => {
      const e = await guardar("agenda", { cita_id: x.id, minutos: numero(f.minutos), confirmo: f.confirmo, decide: f.decide, nota: f.nota });
      if (!e) alGuardar();
      return e;
    }}>
      <Campo t="Minutos hasta tu primer contacto"><input inputMode="numeric" value={f.minutos} onChange={(e) => setF({ ...f, minutos: e.target.value })} placeholder="Meta: 5" /></Campo>
      <Campo t="¿Confirmó que viene?"><SiNo label="Confirmó" v={f.confirmo} set={(v) => setF({ ...f, confirmo: v })} /></Campo>
      <Campo t="¿Quién decide?" ancho><select value={f.decide} onChange={(e) => setF({ ...f, decide: e.target.value })}><option value="">Elegir</option>{["Decide solo", "Con socio, viene a la llamada", "Con socio, no viene", "Con pareja, viene a la llamada", "Con pareja, no viene", "No lo dijo"].map((o) => <option key={o}>{o}</option>)}</select></Campo>
      <Campo t="Nota para el closer" ancho><textarea rows={4} value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Situación, dolor, meta, presupuesto, dudas y qué caso le mostraste" /></Campo>
    </Cajon>
  );
}

// ───────── Revisión de llamadas con puntaje ─────────
function FormRevision({ x, rev, onClose, alGuardar }: { x: { id: string; nombre: string; closer: string; inicio: string; grabacion?: string | null }; rev?: Revision; onClose: () => void; alGuardar: () => void }) {
  const [m, setM] = useState<(number | null)[]>(() => MOMENTOS.map((_, i) => rev?.momentos?.[i] ?? null));
  const [f, setF] = useState({ minuto: rev?.minuto ?? "", dijo: rev?.dijo ?? "", correcta: rev?.correcta ?? "", bien: rev?.hizo_bien ?? "", promesa: rev?.promesa_de_mas ?? null as boolean | null, practicado: rev?.practicado ?? false });
  return (
    <Cajon titulo={`${x.closer} con ${x.nombre || "—"}`} sub={<>{fh(x.inicio)}{x.grabacion && <> · <a href={x.grabacion} target="_blank" rel="noreferrer">Abrir grabación</a></>} · Puntaje {pct(puntaje(m))}</>} onClose={onClose} onSave={async () => {
      const e = await guardar("revision", { cita_id: x.id, momentos: m, minuto: f.minuto, dijo: f.dijo, correcta: f.correcta, hizo_bien: f.bien, promesa_de_mas: f.promesa, practicado: f.practicado });
      if (!e) alGuardar();
      return e;
    }}>
      <Campo t="Minuto exacto del error"><input value={f.minuto} onChange={(e) => setF({ ...f, minuto: e.target.value })} placeholder="32:10 a 33:40" /></Campo>
      <Campo t="¿Prometió algo que no damos?"><SiNo label="Promesa" v={f.promesa} set={(v) => setF({ ...f, promesa: v })} /></Campo>
      <Campo t="Qué dijo" ancho><textarea rows={2} value={f.dijo} onChange={(e) => setF({ ...f, dijo: e.target.value })} /></Campo>
      <Campo t="Qué tenía que decir" ancho><textarea rows={2} value={f.correcta} onChange={(e) => setF({ ...f, correcta: e.target.value })} /></Campo>
      <Campo t="Qué hizo bien" ancho><textarea rows={2} value={f.bien} onChange={(e) => setF({ ...f, bien: e.target.value })} /></Campo>
      <div className="cf-momentos">
        <p className="muted">0 no lo hizo · 1 a medias · 2 bien. Si no correspondía, dejalo vacío.</p>
        {MOMENTOS.map((t, i) => <div key={t}><span>{i + 1}. {t}</span><Seg label={t} value={m[i] == null ? "" : String(m[i])} onChange={(v) => setM(m.map((y, j) => (j === i ? (String(y) === v ? null : Number(v)) : y)))} options={[["0", "0"], ["1", "1"], ["2", "2"]] as const} /></div>)}
      </div>
      <label className="cf-check"><input type="checkbox" checked={f.practicado} onChange={(e) => setF({ ...f, practicado: e.target.checked })} /> Ya lo practicamos</label>
    </Cajon>
  );
}

export function Revisar({ g, recargar }: { g: DatosGestion; recargar: () => void }) {
  const [abre, setAbre] = useState<Llamada | null>(null);
  const rev = (id: string) => g.revisiones.find((x) => x.cita_id === id);
  const vinieron = useMemo(() => g.llamadas.filter((x) => x.resultado === "asistio").sort((a, b) => b.inicio.localeCompare(a.inicio)), [g]);
  const abrirRev = (x: Revision) => setAbre(g.llamadas.find((l) => l.id === x.cita_id) ?? ({ id: x.cita_id, nombre: x.nombre, closer: x.closer, inicio: x.llamada_at } as Llamada));
  const filas = EQUIPO.map((c) => {
    const rs = g.revisiones.filter((x) => x.closer === c);
    const ps = rs.map((x) => puntaje(x.momentos)).filter((x): x is number => x != null);
    const porM = MOMENTOS.map((t, i) => { const v = rs.map((x) => x.momentos?.[i]).filter((x): x is number => x != null); return { t, v: v.length ? v.reduce((a, b) => a + b, 0) / (v.length * 2) : null }; }).filter((x) => x.v != null).sort((a, b) => a.v! - b.v!);
    return { c, n: rs.length, p: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null, flojo: porM[0]?.v != null && porM[0].v < 1 ? porM[0].t : null, pend: rs.filter((x) => x.minuto && !x.practicado).length };
  });
  return <>
    <Panel titulo="Corrección de hoy" extra={<span className="muted">15 min por closer: 2 escuchar el minuto · 3 la frase correcta · 8 practicarla 3 veces · 2 dónde la usa hoy</span>}>
      <div className="cg-tres">
        {EQUIPO.map((c) => {
          const x = g.revisiones.find((y) => y.closer === c && y.minuto && !y.practicado);
          const sug = vinieron.find((y) => y.closer === c && !y.cerro && !rev(y.id));
          return <article key={c}><h3>{c}</h3>{x ? <>
            <p><b>{x.nombre}</b> · minuto {x.minuto}</p>
            {x.dijo && <p><span className="muted">Dijo</span> {x.dijo}</p>}
            {x.correcta && <p><span className="muted">Tenía que decir</span> {x.correcta}</p>}
            <p className="cg-acc"><button className="link" onClick={() => abrirRev(x)}>Abrir</button><button className="link" onClick={async () => { if (!(await guardar("revision", { ...x, practicado: true }))) recargar(); }}>Marcar practicado</button></p>
          </> : sug ? <><p>Falta elegir el minuto. La última sin venta: <b>{sug.nombre}</b>, {fh(sug.inicio)}{sug.objecion ? `, «${sug.objecion}»` : ""}.</p><p className="cg-acc"><button className="link" onClick={() => setAbre(sug)}>Revisar esta llamada</button></p></>
            : <p className="muted">Sin llamadas para corregir. Hoy no se junta.</p>}</article>;
        })}
      </div>
    </Panel>
    <Panel titulo="Puntaje por closer" extra={<span className="muted">Últimos 60 días</span>}>
      <Tabla rows={filas} cols={[
        { k: "c", label: "Closer", align: "l", get: (x) => x.c }, { k: "n", label: "Revisadas", get: (x) => num(x.n) }, { k: "p", label: "Puntaje", get: (x) => pct(x.p) },
        { k: "f", label: "Momento más flojo", align: "l", get: (x) => x.flojo ?? "—" }, { k: "k", label: "Por practicar", get: (x) => num(x.pend) },
      ]} />
    </Panel>
    <Panel titulo={`Llamadas para revisar · ${vinieron.length}`} extra={<span className="muted">Las que asistieron en 14 días. Tocá una para ponerle puntaje.</span>}>
      <Tabla rows={vinieron} porPagina={15} onRow={setAbre} buscar={(x) => `${x.nombre} ${x.closer}`} vacio="Sin llamadas" cols={[
        { k: "f", label: "Llamada", align: "l", get: (x) => fh(x.inicio) }, { k: "n", label: "Lead", align: "l", get: (x) => x.nombre }, { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
        { k: "p", label: "Producto", get: (x) => <ChipProd p={x.producto} /> }, { k: "r", label: "Resultado", get: (x) => (x.cerro ? <span className="cd-ok">Compró</span> : x.oferta ? "Con oferta" : x.oferta === false ? <span className="cd-mal">Sin oferta</span> : "—") },
        { k: "o", label: "Objeción", align: "l", cls: () => "cd-obj", get: (x) => x.objecion ?? "—" }, { k: "g", label: "Grabación", get: (x) => (x.grabacion ? <a href={x.grabacion} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Abrir</a> : <span className="cd-falta">Falta</span>) },
        { k: "s", label: "Puntaje", get: (x) => { const y = rev(x.id); return y ? pct(puntaje(y.momentos)) : <span className="link">Revisar</span>; } },
      ]} />
    </Panel>
    {abre && <FormRevision x={abre} rev={rev(abre.id)} onClose={() => setAbre(null)} alGuardar={recargar} />}
  </>;
}

// ───────── 1 a 1 ─────────
export function UnoAUno({ d, g, dia, recargar }: { d: Datos; g: DatosGestion; dia: string; recargar: () => void }) {
  const [p, setP] = useState(() => { const x = new URLSearchParams(location.search).get("persona") ?? ""; return [...EQUIPO, "Laura"].includes(x) ? x : "Luca"; });
  useEffect(() => { const q = new URLSearchParams(location.search); q.set("persona", p); history.replaceState(null, "", `?${q}`); }, [p]);
  return <>
    <Seg label="Persona" className="seg-grande" value={p} onChange={setP} options={[...EQUIPO, "Laura"].map((x) => [x, x] as const)} />
    <Ficha key={`${p}${lunes(dia)}`} p={p} d={d} g={g} dia={dia} recargar={recargar} />
  </>;
}
const cero = { citas: 0, asistio: 0, no_vino: 0, sin_resultado: 0, por_venir: 0, oferta: 0, oferta_sin_dato: 0, cierres: 0, sin_fecha: 0, pidio_pago: 0, pago_sin_dato: 0 };
function Ficha({ p, d, g, dia, recargar }: { p: string; d: Datos; g: DatosGestion; dia: string; recargar: () => void }) {
  const sem = lunes(dia);
  const mio = g.uno.filter((x) => x.persona === p);
  const actual = mio.find((x) => x.semana === sem), previo = mio.find((x) => x.semana < sem);
  const [f, setF] = useState({ numero: actual?.numero ?? "", conducta: actual?.conducta ?? "", compromiso: actual?.compromiso ?? "", vence: actual?.vence ?? "", agus: actual?.compromiso_agus ?? "" });
  const [msg, setMsg] = useState<string | null>(null);
  const t = (k: Tramo["tramo"], c: string) => ({ ...cero, ...(d.tramos.find((x) => x.tramo === k && x.clave === c) ?? {}) });
  const A = t("sem", p), B = t("sem_ant", p), T = t("sem", "Total");
  const as = (x: typeof A) => r(x.asistio, x.asistio + x.no_vino), of = (x: typeof A) => r(x.oferta, x.asistio - x.oferta_sin_dato), ci = (x: typeof A) => r(x.cierres, x.asistio);
  const f1 = (v: number | null, a: number, b: number) => (v == null ? "—" : `${pct(v)} (${a}/${b})`);
  const ag = (desde: number, hasta: number) => { const xs = g.agendas.filter((x) => { const n = (+new Date(`${dia}T12:00:00`) - +new Date(`${diaDe(x.creada)}T12:00:00`)) / 864e5; return !x.cancelada && n >= desde && n <= hasta; }); const m = xs.filter((x) => x.minutos != null); return { n: xs.length, m: m.length, ok: m.filter((x) => x.minutos! <= META.minutos).length, hoy: xs.filter((x) => diaDe(x.creada) === diaDe(x.llamada)).length, conf: xs.filter((x) => x.confirmo).length }; };
  const L1 = ag(0, 6), L0 = ag(7, 13), T0 = t("sem_ant", "Total");
  const filas: [string, ReactNode, ReactNode, ReactNode][] = p === "Laura" ? [
    ["Agendas nuevas", L1.n, L0.n, "—"], [`Contactadas en ${META.minutos} min o menos`, L1.m ? f1(r(L1.ok, L1.m), L1.ok, L1.m) : "Sin cargar", L0.m ? f1(r(L0.ok, L0.m), L0.ok, L0.m) : "Sin cargar", "100%"],
    ["Para el mismo día", f1(r(L1.hoy, L1.n), L1.hoy, L1.n), f1(r(L0.hoy, L0.n), L0.hoy, L0.n), "Que suba"], ["Confirmaron", f1(r(L1.conf, L1.n), L1.conf, L1.n), f1(r(L0.conf, L0.n), L0.conf, L0.n), "—"],
    ["Asistencia del equipo", f1(as(T), T.asistio, T.asistio + T.no_vino), f1(as(T0), T0.asistio, T0.asistio + T0.no_vino), pct(META.asistencia)], ["Oferta del equipo", f1(of(T), T.oferta, T.asistio - T.oferta_sin_dato), f1(of(T0), T0.oferta, T0.asistio - T0.oferta_sin_dato), pct(META.oferta)],
  ] : [
    ["Llamadas", A.citas, B.citas, T.citas], ["Asistencia", f1(as(A), A.asistio, A.asistio + A.no_vino), f1(as(B), B.asistio, B.asistio + B.no_vino), pct(as(T))], ["Oferta", f1(of(A), A.oferta, A.asistio - A.oferta_sin_dato), f1(of(B), B.oferta, B.asistio - B.oferta_sin_dato), pct(of(T))],
    ["Pidió el pago", A.asistio - A.pago_sin_dato ? f1(r(A.pidio_pago, A.asistio - A.pago_sin_dato), A.pidio_pago, A.asistio - A.pago_sin_dato) : "Sin cargar", B.asistio - B.pago_sin_dato ? f1(r(B.pidio_pago, B.asistio - B.pago_sin_dato), B.pidio_pago, B.asistio - B.pago_sin_dato) : "Sin cargar", T.asistio - T.pago_sin_dato ? pct(r(T.pidio_pago, T.asistio - T.pago_sin_dato)) : "—"],
    ["Cierre sobre asistencias", f1(ci(A), A.cierres, A.asistio), f1(ci(B), B.cierres, B.asistio), pct(ci(T))], ["Sin resultado cargado", A.sin_resultado, B.sin_resultado, T.sin_resultado], ["Sin próxima fecha", A.sin_fecha, B.sin_fecha, T.sin_fecha],
  ];
  const peor = g.revisiones.filter((x) => x.closer === p).sort((a, b) => (puntaje(a.momentos) ?? 9) - (puntaje(b.momentos) ?? 9))[0];
  const pend = d.pendientes.filter((x) => x.closer === p);
  const guardarUno = async (x: Partial<Uno> & { semana: string }) => { const e = await guardar("uno", { persona: p, ...x }); setMsg(e ?? "Guardado."); if (!e) recargar(); };
  return <>
    <div className="fila2 cd-fila">
      <Panel titulo="Sus números" extra={<span className="muted">Últimos 7 días</span>}>
        <table className="t2"><thead><tr><th className="l">Dato</th><th>Esta semana</th><th>La anterior</th><th>{p === "Laura" ? "Meta" : "Equipo"}</th></tr></thead><tbody>{filas.map((x) => <tr key={x[0]}><td className="l">{x[0]}</td><td><b>{x[1]}</b></td><td>{x[2]}</td><td>{x[3]}</td></tr>)}</tbody></table>
      </Panel>
      <Panel titulo="Para abrir en la reunión">
        <div className="cg-lista">
          <div><b>Lo que quedó acordado</b>{previo ? <p>{previo.compromiso ?? "—"}{previo.vence ? ` · para el ${dm(previo.vence)}` : ""}<br /><span className="muted">¿Lo cumplió?</span> <SiNo label="Cumplió" v={previo.cumplido} set={(v) => guardarUno({ ...previo, cumplido: v })} /></p> : <p className="muted">Es el primer 1 a 1: todavía no hay acuerdo anterior.</p>}{previo?.compromiso_agus && <p><span className="muted">Lo tuyo:</span> {previo.compromiso_agus}</p>}</div>
          {p !== "Laura" && <div><b>La llamada para escuchar</b>{peor ? <p>{peor.nombre}, {fh(peor.llamada_at)} · puntaje {pct(puntaje(peor.momentos))}{peor.minuto ? ` · minuto ${peor.minuto}` : ""}</p> : <p className="muted">Todavía no tiene llamadas revisadas.</p>}</div>}
          {p !== "Laura" && <div><b>Pendientes · {pend.length}</b>{pend.length ? <ul>{pend.slice(0, 8).map((x) => <li key={x.id}>{x.nombre}: {x.falta === "Resultado" ? "falta el resultado" : "sin próxima fecha"} <span className="muted">({fh(x.inicio)})</span></li>)}</ul> : <p className="muted">Nada pendiente.</p>}</div>}
        </div>
      </Panel>
    </div>
    <Panel titulo={`Acuerdo de la semana del ${dm(sem)}`} extra={msg && <span className="muted">{msg}</span>}>
      <form className="cf cf-linea" onSubmit={(e) => { e.preventDefault(); guardarUno({ semana: sem, numero: f.numero, conducta: f.conducta, compromiso: f.compromiso, vence: f.vence || null, compromiso_agus: f.agus, cumplido: actual?.cumplido ?? null }); }}>
        <Campo t="El único número a mover"><input value={f.numero} onChange={(e) => setF({ ...f, numero: e.target.value })} placeholder={p === "Laura" ? "Ej.: contacto en 5 min" : "Ej.: pedir el pago, de 2 a 5"} /></Campo>
        <Campo t="La conducta que lo mueve"><input value={f.conducta} onChange={(e) => setF({ ...f, conducta: e.target.value })} /></Campo>
        <Campo t={`Compromiso de ${p}`}><input value={f.compromiso} onChange={(e) => setF({ ...f, compromiso: e.target.value })} /></Campo>
        <Campo t="Para cuándo"><input type="date" value={f.vence} onChange={(e) => setF({ ...f, vence: e.target.value })} /></Campo>
        <Campo t="Compromiso tuyo"><input value={f.agus} onChange={(e) => setF({ ...f, agus: e.target.value })} /></Campo>
        <button className="primary">Guardar acuerdo</button>
      </form>
    </Panel>
    {mio.length > 1 && <Panel titulo="Acuerdos anteriores"><Tabla rows={mio.filter((x) => x.semana !== sem)} cols={[
      { k: "s", label: "Semana", align: "l", get: (x) => dm(x.semana) }, { k: "n", label: "Número", align: "l", get: (x) => x.numero ?? "—" }, { k: "c", label: "Compromiso", align: "l", cls: () => "cd-obj", get: (x) => x.compromiso ?? "—" }, { k: "k", label: "Cumplió", get: (x) => (x.cumplido == null ? "—" : x.cumplido ? <span className="cd-ok">Sí</span> : <span className="cd-mal">No</span>) },
    ]} /></Panel>}
  </>;
}

// ───────── El mes contra la meta (DFY) ─────────
export function Mes({ d, g, dia }: { d: Datos; g: DatosGestion; dia: string }) {
  const m = g.metas;
  if (!m) return <div className="vacio">Sin metas cargadas.</div>;
  const T = { ...cero, ...(d.tramos.find((x) => x.tramo === "mes" && x.clave === "Total") ?? {}) };
  const v = d.ventas_mes.reduce((a, x) => ({ n: a.n + x.n, vendido: a.vendido + Number(x.vendido), cobrado: a.cobrado + Number(x.cobrado) }), { n: 0, vendido: 0, cobrado: 0 });
  const as = r(T.asistio, T.asistio + T.no_vino), of = r(T.oferta, T.asistio - T.oferta_sin_dato), ci = r(v.n, T.asistio);
  const [y, mm, dd] = dia.split("-").map(Number), dias = new Date(y, mm, 0).getDate(), parte = dd / dias;
  const esMes = m.mes.slice(0, 7) === dia.slice(0, 7);
  const nec = m.clientes / (m.agendas * m.asistencia);
  const nombre = new Date(`${dia}T12:00:00`).toLocaleDateString("es", { month: "long" });
  const fila = (t: string, real: string, plan: string, ok: boolean | null, lee: string) => ({ t, real, plan, ok, lee });
  const filas = [
    fila("Agendas DFY", num(d.agendas_mes), num(m.agendas), d.agendas_mes >= m.agendas * parte, `A esta altura del mes tocan ${num(m.agendas * parte)}`),
    fila("Asistencia", as == null ? "—" : `${pct(as)} (${T.asistio}/${T.asistio + T.no_vino})`, pct(m.asistencia), as == null ? null : as >= m.asistencia, T.sin_resultado ? `${T.sin_resultado} llamadas sin resultado` : "Todo cargado"),
    fila("Oferta", of == null ? "—" : `${pct(of)} (${T.oferta}/${T.asistio - T.oferta_sin_dato})`, pct(m.oferta), of == null ? null : of >= m.oferta, "Sobre los que asistieron"),
    fila("Cierre sobre asistencias", ci == null ? "—" : `${pct(ci)} (${v.n}/${T.asistio})`, `${pct(m.cierre_min)} mínimo, ${pct(m.cierre_plan)} plan`, ci == null ? null : ci >= m.cierre_min, `Para llegar a ${m.clientes} hace falta ${dec(nec * 100)}%`),
    fila("Clientes DFY", num(v.n), num(m.clientes), v.n >= m.clientes * parte, `A esta altura del mes tocan ${dec(m.clientes * parte)}`),
    fila("Vendido", money(v.vendido), money(m.meta_usd), v.vendido >= m.meta_usd * parte, `Cobrado ${money(v.cobrado)}`),
  ];
  const cl = d.tramos.filter((x) => x.tramo === "mes" && x.clave !== "Total").sort((a, b) => b.citas - a.citas);
  const con = (a: number | null, c: number | null) => (a == null || c == null ? "—" : dec(m.agendas * a * c));
  return <>
    <div className="kpis6 cg-k4">
      <Kpi label="Clientes DFY del mes" value={`${v.n} de ${m.clientes}`} sub={`Vendido ${money(v.vendido)} de ${money(m.meta_usd)}`} />
      <Kpi label="Con los números de hoy" value={con(as, ci)} sub={`clientes con ${m.agendas} agendas`} tone={as != null && ci != null && m.agendas * as * ci < m.clientes ? "alerta" : ""} />
      <Kpi label="Con el mínimo" value={con(m.asistencia, m.cierre_min)} sub={`${pct(m.asistencia)} asiste y ${pct(m.cierre_min)} cierra`} />
      <Kpi label="Con el plan" value={con(m.asistencia, m.cierre_plan)} sub={`${pct(m.asistencia)} asiste y ${pct(m.cierre_plan)} cierra`} />
    </div>
    <Panel titulo={`${nombre[0].toUpperCase()}${nombre.slice(1)} contra la meta`} extra={<span className="muted">Solo DFY{esMes ? "" : " · se compara con la meta de enero"}</span>}>
      <Tabla rows={filas} cols={[
        { k: "t", label: "Dato", align: "l", get: (x) => x.t }, { k: "r", label: "Real", get: (x) => <span className={x.ok == null ? "" : x.ok ? "cd-ok" : "cd-mal"}>{x.real}</span> }, { k: "p", label: "Meta", get: (x) => x.plan }, { k: "l", label: "Lectura", align: "l", get: (x) => <span className="muted">{x.lee}</span> },
      ]} />
    </Panel>
    <Panel titulo="Por closer en el mes" extra={<span className="muted">DFY · para comparar entre sí, esperar a 20 asistencias de cada uno</span>}>
      <Tabla rows={cl} cols={[
        { k: "c", label: "Closer", align: "l", get: (x) => x.clave }, { k: "l", label: "Llamadas", get: (x) => num(x.citas) }, { k: "a", label: "Asistencia", get: (x) => pct(r(x.asistio, x.asistio + x.no_vino)) }, { k: "o", label: "Oferta", get: (x) => pct(r(x.oferta, x.asistio - x.oferta_sin_dato)) },
        { k: "v", label: "Clientes", get: (x) => num(d.ventas_mes.find((y) => y.closer === x.clave)?.n ?? 0) }, { k: "b", label: "Cobrado", get: (x) => money(Number(d.ventas_mes.find((y) => y.closer === x.clave)?.cobrado ?? 0)) }, { k: "f", label: "Sin próxima fecha", get: (x) => num(x.sin_fecha) },
      ]} />
    </Panel>
  </>;
}

// ───────── Qué trae cada anuncio a la llamada ─────────
interface Origen { fuente: string; anuncio: string; llamadas: number; asistio: number; no_vino: number; oferta: number; oferta_sin_dato: number; cierres: number; dfy: number; objeciones: { o: string; n: number }[] | null }
export function PorOrigen({ dia, reloadKey }: { dia: string; reloadKey: number }) {
  const [rows, setRows] = useState<Origen[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let vivo = true; rpcReintento<Origen[]>("com_por_origen", { p_dia: dia }).then(({ data, error }) => { if (vivo) { setRows(data); setErr(error?.message ?? null); } }); return () => { vivo = false; }; }, [dia, reloadKey]);
  if (err) return <p className="error">Error: {err}</p>;
  if (!rows) return <div className="vacio">Cargando…</div>;
  const suma = (xs: Origen[]) => xs.reduce((a, x) => ({ ...a, llamadas: a.llamadas + x.llamadas, asistio: a.asistio + x.asistio, no_vino: a.no_vino + x.no_vino, oferta: a.oferta + x.oferta, oferta_sin_dato: a.oferta_sin_dato + x.oferta_sin_dato, cierres: a.cierres + x.cierres, dfy: a.dfy + x.dfy }), { llamadas: 0, asistio: 0, no_vino: 0, oferta: 0, oferta_sin_dato: 0, cierres: 0, dfy: 0 });
  const obj = Object.entries(rows.flatMap((x) => x.objeciones ?? []).reduce<Record<string, number>>((a, x) => ({ ...a, [nom(x.o)]: (a[nom(x.o)] ?? 0) + x.n }), {})).map(([o, n]) => ({ o, n })).sort((a, b) => b.n - a.n);
  const fuentes = ["Ads", "Orgánico y otros"].map((f) => ({ fuente: f, anuncio: f, objeciones: null, ...suma(rows.filter((x) => x.fuente === f)) }));
  const cols = (t: string) => [
    { k: "a", label: t, align: "l" as const, get: (x: Origen) => x.anuncio }, { k: "l", label: "Llamadas", get: (x: Origen) => num(x.llamadas) }, { k: "d", label: "De DFY", get: (x: Origen) => num(x.dfy) },
    { k: "s", label: "Asistencia", get: (x: Origen) => <>{pct(r(x.asistio, x.asistio + x.no_vino))} <span className="muted">{x.asistio}/{x.asistio + x.no_vino}</span></> }, { k: "o", label: "Oferta", get: (x: Origen) => <>{pct(r(x.oferta, x.asistio - x.oferta_sin_dato))} <span className="muted">{x.oferta}/{x.asistio - x.oferta_sin_dato}</span></> },
    { k: "c", label: "Ventas", get: (x: Origen) => (x.cierres ? <span className="cd-ok">{x.cierres}</span> : "0") },
  ];
  return <>
    <div className="fila2 cd-fila">
      <Panel titulo="Anuncios y orgánico" extra={<span className="muted">Últimos 30 días</span>}><Tabla rows={fuentes} cols={cols("Origen")} /></Panel>
      <Panel titulo="Por qué no compran" extra={<span className="muted">Una llamada puede tener más de un motivo</span>}><Tabla rows={obj} porPagina={8} vacio="Sin objeciones cargadas" cols={[{ k: "o", label: "Objeción", align: "l", get: (x) => x.o }, { k: "n", label: "Veces", get: (x) => num(x.n) }]} /></Panel>
    </div>
    <Panel titulo="Qué llega a la llamada con cada anuncio" extra={<span className="muted">Con menos de 20 asistencias es una señal, no una conclusión</span>}>
      <Tabla rows={rows.filter((x) => x.fuente === "Ads")} porPagina={15} buscar={(x) => x.anuncio} cols={[...cols("Anuncio"), { k: "ob", label: "Objeción más repetida", align: "l" as const, cls: () => "cd-obj", get: (x: Origen) => (x.objeciones?.length ? `${nom(x.objeciones[0].o)} (${x.objeciones[0].n})` : "—") }]} />
    </Panel>
  </>;
}

// ───────── Candidatos ─────────
export function Candidatos({ g, recargar }: { g: DatosGestion; recargar: () => void }) {
  const [x, setX] = useState<Candidato | null>(null);
  return <Panel titulo={`Candidatos · ${g.candidatos.length}`} extra={<button className="link" onClick={() => setX({ nombre: "", puesto: "Closer", etapa: "Grupal", entrevista: null, cierra: null, ultima_perdida: null, coacheable: null, decision: null })}>Agregar candidato</button>}>
    <Tabla rows={g.candidatos} porPagina={15} onRow={setX} buscar={(c) => c.nombre} vacio="Todavía no hay candidatos cargados" cols={[
      { k: "n", label: "Nombre", align: "l", get: (c) => c.nombre }, { k: "p", label: "Puesto", get: (c) => c.puesto }, { k: "e", label: "Etapa", get: (c) => c.etapa }, { k: "f", label: "Entrevista", get: (c) => dm(c.entrevista) },
      { k: "c", label: "Aplica lo que se le corrige", get: (c) => (c.coacheable == null ? "—" : ["No", "A medias", "Sí"][c.coacheable]) }, { k: "d", label: "Decisión", align: "l", get: (c) => c.decision ?? "—" },
    ]} />
    {x && <Cajon titulo={x.id ? x.nombre : "Candidato nuevo"} onClose={() => setX(null)} onSave={async () => { if (!x.nombre.trim()) return "Falta el nombre."; const e = await guardar("candidato", { ...x }); if (!e) recargar(); return e; }}>
      <Campo t="Nombre" ancho><input value={x.nombre} onChange={(e) => setX({ ...x, nombre: e.target.value })} /></Campo>
      <Campo t="Puesto"><select value={x.puesto} onChange={(e) => setX({ ...x, puesto: e.target.value })}>{["Closer", "Setter"].map((o) => <option key={o}>{o}</option>)}</select></Campo>
      <Campo t="Etapa"><select value={x.etapa} onChange={(e) => setX({ ...x, etapa: e.target.value })}>{["Grupal", "Técnica con role play", "Cultura con Ale", "Contratado", "Descartado"].map((o) => <option key={o}>{o}</option>)}</select></Campo>
      <Campo t="Entrevista"><input type="date" value={x.entrevista ?? ""} onChange={(e) => setX({ ...x, entrevista: e.target.value })} /></Campo>
      <Campo t="¿Aplica lo que se le corrige?"><Seg label="Aplica" value={x.coacheable == null ? "" : String(x.coacheable)} onChange={(v) => setX({ ...x, coacheable: Number(v) })} options={[["0", "No"], ["1", "A medias"], ["2", "Sí"]] as const} /></Campo>
      <Campo t="Qué cierra hoy: ticket, cuánto y de dónde venían" ancho><textarea rows={2} value={x.cierra ?? ""} onChange={(e) => setX({ ...x, cierra: e.target.value })} /></Campo>
      <Campo t="Su última venta perdida y por qué la perdió" ancho><textarea rows={2} value={x.ultima_perdida ?? ""} onChange={(e) => setX({ ...x, ultima_perdida: e.target.value })} /></Campo>
      <Campo t="Decisión y próximo paso" ancho><textarea rows={2} value={x.decision ?? ""} onChange={(e) => setX({ ...x, decision: e.target.value })} /></Campo>
    </Cajon>}
  </Panel>;
}

// Lo que ve el closer (o Laura) de su propia corrección y su acuerdo
export function MiCorreccion({ g }: { g: DatosGestion }) {
  const x = g.revisiones.find((y) => y.minuto && !y.practicado), u = g.uno[0];
  if (!x && !u) return null;
  return <Panel titulo="Lo tuyo"><div className="cg-lista">
    {x && <div><b>Para practicar: {x.nombre}, minuto {x.minuto}</b>{x.dijo && <p><span className="muted">Dijiste</span> {x.dijo}</p>}{x.correcta && <p><span className="muted">Probá</span> {x.correcta}</p>}</div>}
    {u && <div><b>Tu acuerdo de la semana</b><p>{u.compromiso ?? "—"}{u.vence ? ` · para el ${dm(u.vence)}` : ""}</p></div>}
  </div></Panel>;
}

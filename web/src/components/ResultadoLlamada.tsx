// 02-01-2027 (Agustín): qué pasó con cada llamada se carga acá y GHL recibe el cambio (función resultado-llamada).
// Candado: cuando termina la llamada de un closer, el dashboard se bloquea hasta que la cargue. Agustín y Laura no se bloquean.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { llamar } from "../lib/fathom";
import { supabase } from "../lib/supabase";
import { diaDe, diaLargo, enDias, horaDe } from "../lib/chile";
import { ghlContacto } from "./ui";
import { Modal } from "./Modal";

type Vino = "asistio" | "no_vino" | "reprogramada";
type Quedo = "compro" | "reserva" | "P5" | "P3" | "P1" | "no_califica";
interface D {
  vino: Vino | null; oferta: boolean | null; plan: string | null; resultado: Quedo | null; motivo: string | null; proxima: string | null; nota: string; grabacion: string; minuto: number | string | null; pidio_pago: boolean | null; frase: string;
  calificacion: string | null; valor: number | string | null; cobrado: number | string | null; plan_pago: string | null; metodo: string | null; cuotas: string | null; cobro_fecha: string | null; monto_reserva: number | string | null;
  razon_reserva: string | null; reagenda_razon: string | null; reagenda_fecha: string | null; no_show: boolean | null;
}
interface Leido { contact_id: string; nombre: string; cita: { id: string; inicio: string; closer: string | null } | null; sin_oportunidad: boolean; ganada: boolean; posterior: boolean; futura: string | null; completa: boolean; automatica: boolean; datos: D; resumen: string | null }

const PLANES = [["22500", "30M · US$22.500"], ["10000", "10M · US$10.000"], ["otro", "Otro"]] as const;
const QUEDO = [["compro", "Compró"], ["reserva", "Reservó"], ["P5", "P5 · Compra este mes"], ["P3", "P3 · A futuro"], ["P1", "P1 · No interesado"], ["no_califica", "No califica"]] as const;
const MOTIVOS = ["Capacidad de pago", "Socio / pareja", "Contrato", "Está viendo otras opciones", "Confianza en la empresa", "Logístico", "Tiene que pensarlo", "Quiere hacerlo después", "No toma decisiones en caliente",
  "Confianza en Ale", "Confianza en el vehículo", "Capacidad de él mismo", "Caro", "Confianza en el closer", "Malas experiencias", "Miedo al éxito", "Ghosteó", "Lo quiere hacer por su cuenta"];
const METODO = ["Stripe", "Whop", "ACH", "Transferencia / Wire", "Financiera"], PAGO = ["Contado", "Cuotas", "Suscripción Whop", "Financiera", "Reserva + saldo"], RAZON = ["Conflicto de agenda", "Problema técnico", "Pidió otro día", "Reprogramó el closer", "Otro"];

const Op = ({ on, set, children, tono = "" }: { on: boolean; set: () => void; children: ReactNode; tono?: string }) => <button type="button" aria-pressed={on} className={tono} onClick={set}>{children}</button>;
export const Pregunta = ({ t, children }: { t: string; children: ReactNode }) => <fieldset className="rl-p"><legend>{t}</legend>{children}</fieldset>;
const Lista = ({ v, set, xs, vacio = "Elegir" }: { v: string | null; set: (v: string) => void; xs: readonly string[]; vacio?: string }) => <select value={v ?? ""} onChange={(e) => set(e.target.value)}><option value="">{vacio}</option>{xs.map((x) => <option key={x}>{x}</option>)}</select>;
/** Próximo contacto con un toque, o cualquier fecha */
export function Cuando({ v, set, desde }: { v: string | null; set: (v: string) => void; desde?: string }) {
  const ops = [["Mañana", enDias(1)], ["En 3 días", enDias(3)], ["En 1 semana", enDias(7)]] as const;
  return <div className="rl-op">{ops.map(([t, d]) => <Op key={t} on={v === d} set={() => set(d)}>{t}</Op>)}<input type="date" aria-label="Otra fecha" min={desde ?? diaDe(Date.now())} value={v ?? ""} onChange={(e) => set(e.target.value)} /></div>;
}

/** Formulario único del resultado: por llamada (citaId) o por lead en seguimiento (oppId) */
export function FormResultado({ citaId, oppId, alGuardar, alFallar, pie }: { citaId?: string; oppId?: string; alGuardar: (d: { nombre: string }) => void; alFallar?: () => void; pie?: ReactNode }) {
  const [x, setX] = useState<Leido | null>(null);
  const [f, setF] = useState<D | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [va, setVa] = useState(false);
  const clave = citaId ? { cita_id: citaId } : { opp_id: oppId };
  const falla = useRef(alFallar); falla.current = alFallar;
  const leer = useCallback(async () => {
    setErr(null);
    const { data, error } = await llamar<Leido>("resultado-llamada", { accion: "leer", ...(citaId ? { cita_id: citaId } : { opp_id: oppId }) });
    if (error || !data) { setErr(error ?? "No se pudo leer la llamada."); falla.current?.(); return; }
    setX(data); setF(data.datos);
  }, [citaId, oppId]);
  useEffect(() => { leer(); }, [leer]);
  if (!x || !f) return <div className="rl">{err ? <><p className="error" role="alert">{err}</p><div className="rl-pie"><button type="button" className="primary" onClick={leer}>Probar de nuevo</button>{pie}</div></> : <p className="muted">Leyendo lo que ya está en GHL…</p>}</div>;

  const pon = (c: Partial<D>) => { setF({ ...f, ...c }); setErr(null); };
  const quedar = (r: Quedo) => {
    const pago = r === "compro" || r === "reserva";
    pon({ resultado: r, ...(pago ? { oferta: true, valor: f.valor ?? (f.plan === "22500" || f.plan === "10000" ? f.plan : null) } : {}), ...(r === "P5" && !(f.proxima && f.proxima >= diaDe(Date.now())) ? { proxima: enDias(1) } : r === "P3" && !(f.proxima && f.proxima >= diaDe(Date.now())) ? { proxima: enDias(7) } : {}) });
  };
  const fue = f.vino === "asistio", r = f.resultado, pago = r === "compro" || r === "reserva";
  const cobrado = Number(r === "reserva" ? f.monto_reserva : f.cobrado) || 0, saldo = (Number(f.valor) || 0) - cobrado;
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setVa(true); setErr(null);
    const { error } = await llamar("resultado-llamada", { accion: "guardar", ...clave, datos: f });
    setVa(false);
    if (error) { setErr(error); alFallar?.(); return; }
    alGuardar({ nombre: x.nombre });
  };
  const plata = (k: "valor" | "cobrado" | "monto_reserva", t: string) => <label>{t}<input inputMode="numeric" value={f[k] ?? ""} onChange={(e) => pon({ [k]: e.target.value.replace(/[^\d]/g, "") })} placeholder="US$" /></label>;

  return (
    <form className="rl" onSubmit={guardar}>
      {x.automatica && <p className="rl-aviso">Fathom ya completó esta llamada. Revisa que esté bien y guarda.</p>}
      {x.posterior && <p className="rl-aviso">Este lead ya tuvo otra llamada después. Esta queda en el historial y no cambia su etapa.</p>}
      {x.sin_oportunidad && <p className="rl-aviso">Este lead no tiene oportunidad en GHL: el resultado queda solo en el dashboard.</p>}
      <Pregunta t="¿Asistió?"><div className="rl-op tres">
        <Op on={fue} set={() => pon({ vino: "asistio" })} tono="si">Asistió</Op><Op on={f.vino === "no_vino"} set={() => pon({ vino: "no_vino" })} tono="no">No vino</Op><Op on={f.vino === "reprogramada"} set={() => pon({ vino: "reprogramada" })}>Reprogramó</Op></div></Pregunta>

      {fue && <>
        <Pregunta t="¿Ofertaste?"><div className="rl-op"><Op on={f.oferta === true} set={() => pon({ oferta: true })}>Sí</Op><Op on={f.oferta === false} set={() => pon({ oferta: false, ...(pago ? { resultado: null } : {}) })}>No</Op></div></Pregunta>
        {f.oferta && <Pregunta t="¿Qué plan?"><div className="rl-op">{PLANES.map(([k, t]) => <Op key={k} on={f.plan === k} set={() => pon({ plan: k, ...(pago && k !== "otro" ? { valor: k } : {}) })}>{t}</Op>)}</div></Pregunta>}
        <Pregunta t="¿En qué quedó?"><div className="rl-op dos">{QUEDO.map(([k, t]) => <Op key={k} on={r === k} set={() => quedar(k)}>{t}</Op>)}</div></Pregunta>
        {(r === "P5" || r === "P3" || r === "P1") && <label>¿Por qué no cerró?<Lista v={f.motivo} set={(v) => pon({ motivo: v })} xs={MOTIVOS} /></label>}
        {(r === "P5" || r === "P3") && <Pregunta t="¿Cuándo lo contactas?"><Cuando v={f.proxima} set={(v) => pon({ proxima: v })} /></Pregunta>}
        {r === "no_califica" && <Pregunta t="¿Cómo lo marcas?"><div className="rl-op"><Op on={f.calificacion !== "Anti-ICP"} set={() => pon({ calificacion: "Descalificado" })}>Descalificado</Op><Op on={f.calificacion === "Anti-ICP"} set={() => pon({ calificacion: "Anti-ICP" })}>Anti-ICP</Op></div></Pregunta>}
        {pago && <div className="rl-dos">
          {plata("valor", "Valor total")}{r === "compro" ? plata("cobrado", "Cobrado hoy") : plata("monto_reserva", "Monto de la reserva")}
          <label>Cómo pagó<Lista v={f.metodo} set={(v) => pon({ metodo: v })} xs={METODO} /></label>
          {r === "compro" && <label>Plan de pago<Lista v={f.plan_pago} set={(v) => pon({ plan_pago: v })} xs={PAGO} /></label>}
          {f.plan_pago === "Cuotas" && r === "compro" && <label>Cuotas<Lista v={f.cuotas == null ? null : String(f.cuotas)} set={(v) => pon({ cuotas: v })} xs={["1", "2", "3", "4", "5"]} /></label>}
          {r === "reserva" && <label>Por qué reservó<Lista v={f.razon_reserva} set={(v) => pon({ razon_reserva: v })} xs={["Puede comenzar mas tarde", "Movilizar recursos"]} /></label>}
          {saldo > 0 && <label>Próximo cobro (faltan US${saldo.toLocaleString("es")})<input type="date" value={f.cobro_fecha ?? ""} min={diaDe(Date.now())} onChange={(e) => pon({ cobro_fecha: e.target.value })} /></label>}
        </div>}
        {r === "compro" && !x.ganada && <p className="rl-aviso">Al guardar queda como venta ganada en GHL.</p>}
      </>}
      {f.vino === "no_vino" && <Pregunta t="¿Lo pasamos a No Show?"><div className="rl-op dos"><Op on={f.no_show === true} set={() => pon({ no_show: true })}>Sí, y GHL le escribe solo</Op><Op on={f.no_show === false} set={() => pon({ no_show: false })}>No, lo contacto yo</Op></div></Pregunta>}
      {f.vino === "reprogramada" && <div className="rl-dos"><label>¿Por qué?<Lista v={f.reagenda_razon} set={(v) => pon({ reagenda_razon: v })} xs={RAZON} /></label>
        {x.futura ? <p className="nota">Ya tiene otra llamada: {diaLargo(diaDe(x.futura))}, {horaDe(x.futura)}.</p> : <label>Fecha nueva, si ya la sabes<input type="date" value={f.reagenda_fecha ?? ""} min={diaDe(Date.now())} onChange={(e) => pon({ reagenda_fecha: e.target.value })} /></label>}</div>}

      {f.vino && <label>Nota<textarea rows={2} value={f.nota} onChange={(e) => pon({ nota: e.target.value })} placeholder="Lo que hay que saber para el próximo contacto" /></label>}
      {fue && <details className="rl-mas"><summary>Más datos (opcional)</summary><div className="rl-dos">
        {r !== "no_califica" && <label>Calificación<Lista v={f.calificacion} set={(v) => pon({ calificacion: v })} xs={["Calificado", "Descalificado", "Anti-ICP"]} /></label>}
        <label>Minuto en que dijiste el precio<input inputMode="numeric" value={f.minuto ?? ""} onChange={(e) => pon({ minuto: e.target.value.replace(/\D/g, "") })} /></label>
        <label>¿Pediste el pago?<select value={f.pidio_pago == null ? "" : f.pidio_pago ? "si" : "no"} onChange={(e) => pon({ pidio_pago: e.target.value ? e.target.value === "si" : null })}><option value="">Elegir</option><option value="si">Sí</option><option value="no">No</option></select></label>
        <label>Enlace de la grabación<input type="url" value={f.grabacion} onChange={(e) => pon({ grabacion: e.target.value })} placeholder="https://" /></label>
        <label className="ancho">Qué dijo, con sus palabras<textarea rows={2} value={f.frase} onChange={(e) => pon({ frase: e.target.value })} /></label>
      </div></details>}
      {x.resumen && <details className="rl-mas"><summary>Lo que ya sabemos de este lead</summary><p className="rl-res">{x.resumen}</p></details>}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="rl-pie"><button className="primary" disabled={va || !f.vino}>{va ? "Guardando en GHL…" : "Guardar"}</button>{pie}</div>
    </form>
  );
}

// ───────── Bloqueo al terminar una llamada ─────────
interface Falta { closer: string | null; ahora: string; pendientes: { id: string; contact_id: string; nombre: string; inicio: string }[]; siguiente: { id: string; nombre: string; inicio: string; meet: string | null } | null }
const LUEGO = "llamadas-luego", MIN = 60_000;
const leerLuego = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(LUEGO) ?? "{}"); } catch { return {}; } };

export function Candado({ alCargar }: { alCargar: () => void }) {
  const [v, setV] = useState<Falta | null>(null);
  const [luego, setLuego] = useState(leerLuego);
  const [fallo, setFallo] = useState<string | null>(null); // si GHL no responde, no dejamos a nadie encerrado
  const [hechas, setHechas] = useState<string[]>([]);
  const nadie = useRef(false);
  const pedir = useCallback(async () => {
    if (nadie.current || document.visibilityState !== "visible") return;
    const { data, error } = await supabase.rpc("llamadas_por_cargar");
    if (error || !data) return;
    if (!(data as Falta).closer) nadie.current = true;
    setV(data as Falta);
  }, []);
  useEffect(() => {
    pedir();
    const id = setInterval(pedir, 30_000);
    document.addEventListener("visibilitychange", pedir);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", pedir); };
  }, [pedir]);

  const ahora = v ? +new Date(v.ahora) : 0;
  const faltan = (v?.pendientes ?? []).filter((x) => !hechas.includes(x.id) && !(luego[x.id] > Date.now()));
  const x = faltan[0];
  if (!v || !x) return null;
  const posponer = () => { const l = { ...Object.fromEntries(Object.entries(leerLuego()).filter(([, t]) => t > Date.now())), [x.id]: Date.now() + 10 * MIN }; localStorage.setItem(LUEGO, JSON.stringify(l)); setLuego(l); setFallo(null); };
  const reciente = ahora - +new Date(x.inicio) < 120 * MIN, s = v.siguiente, pronto = s && +new Date(s.inicio) - ahora < 10 * MIN ? s : null, u = ghlContacto(x.contact_id);
  const d = diaDe(x.inicio);
  return (
    <Modal key={x.id} fija titulo="¿Qué pasó con esta llamada?" sub={<><b>{x.nombre}</b> · {d === diaDe(ahora) ? "hoy" : diaLargo(d)}, {horaDe(x.inicio)}{faltan.length > 1 && <> · faltan {faltan.length}</>}{u && <> · <a href={u} target="_blank" rel="noreferrer">Ver en GHL</a></>}</>}>
      {pronto && <p className="rl-aviso rl-sig"><span>{+new Date(pronto.inicio) > ahora ? `A las ${horaDe(pronto.inicio)} tienes a` : "Ya empezó tu llamada con"} <b>{pronto.nombre}</b></span>{pronto.meet && <> <a className="meet" href={pronto.meet} target="_blank" rel="noreferrer">Entrar al Meet</a></>}</p>}
      <FormResultado citaId={x.id} alFallar={() => setFallo(x.id)} alGuardar={() => { setHechas((h) => [...h, x.id]); setFallo(null); pedir(); alCargar(); }}
        pie={reciente ? <button type="button" className="bt" onClick={posponer}>Sigo en la llamada</button> : fallo === x.id ? <button type="button" className="bt" onClick={posponer}>Probar en 10 minutos</button> : null} />
    </Modal>
  );
}

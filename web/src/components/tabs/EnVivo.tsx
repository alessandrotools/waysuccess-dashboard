// 01-01-2027 (Agustín): «En vivo», la primera vista de Comercial. Qué hay que atender ahora, sin elegir período.
// Fuente: RPC control_en_vivo(). La base lee GHL (ghl-vivo) y recalcula cada minuto; acá solo se pide la última foto.
// 02-01-2027 (Ale): las tres listas son desplegables y debajo va el calendario de todos los closers (CalendarioClosers).
// Asistencia: la misma cuenta de control_diario_core. Contacto: del ingreso de la agenda calificada al primer movimiento de etapa posterior.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { rpcReintento } from "../../lib/supabase";
import { tiempo } from "../../lib/format";
import { Kpi, ghlContacto, num, pct } from "../ui";
import { sinBajas, type Llamada, type Tramo } from "./ControlDiario";
import { llamar } from "../../lib/fathom";
import { META } from "./Gestion";
import { CalendarioClosers, Meet } from "./CalendarioClosers";

interface Espera { id: string; contact_id: string; nombre: string; closer: string; entro: string; llamada: string; nacio_en_intento: boolean }
interface Proxima { id: string; contact_id: string; nombre: string; inicio: string; closer: string; confirmada: boolean }
interface Contacto { n: number; promedio: number | null; mediana: number | null }
interface Vivo {
  rol: "manager" | "closer" | "setter"; ahora: string; foto: string | null; dia: string;
  lectura: { at: string | null; ok: boolean | null; error: string | null; etapas_nuevas: string[] | null };
  llamadas: Llamada[]; meets?: Record<string, string>; proximas: Proxima[]; tramos: Tramo[]; esperando: Espera[]; contacto: { hoy: Contacto; sem: Contacto };
  numeros: { nuevas: number; contactadas: number; en60: number; triajes: number; intentos: number; hoy: number; confirmadas: number };
}

const TZ = "America/Santiago", VIEJA = 5; // minutos sin una lectura buena para avisar
const RES: Record<Llamada["resultado"], [string, string]> = {
  asistio: ["Asistió", "cd-ok"], no_vino: ["No vino", "cd-mal"], sin_resultado: ["Sin resultado", "cd-falta"],
  por_venir: ["Por venir", ""], en_curso: ["En curso", ""], reprogramada: ["Reprogramada", ""],
};
const hora = (s: string) => new Date(s).toLocaleTimeString("es", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const diaDe = (s: string | number) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
const plural = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;
/** «hoy 16:30», «mañana 11:00» o «lun 4, 18:00» */
function cuando(s: string, ahora: number) {
  const d = diaDe(s), h = hora(s);
  return d === diaDe(ahora) ? `hoy ${h}` : d === diaDe(ahora + 864e5) ? `mañana ${h}` : `${new Date(s).toLocaleDateString("es", { timeZone: TZ, weekday: "short", day: "numeric" })}, ${h}`;
}
function reloj(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m}:${String(s % 60).padStart(2, "0")} min`;
}
const dura = (m: number | null) => (m != null && m >= 1440 ? reloj(m * 60e3) : tiempo(m)); // «1 d 4 h», igual que el reloj de la lista
const Nombre = ({ x }: { x: { contact_id: string; nombre: string } }) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{x.nombre || "Sin nombre"}</a> : <b>{x.nombre || "Sin nombre"}</b>; };

const Desplegable = ({ titulo, n, extra, tono = "", children }: { titulo: string; n: number; extra?: string; tono?: string; children: ReactNode }) => (
  <details className="panel ev-d"><summary><h2>{titulo}</h2><b className={n ? tono : ""}>{num(n)}</b>{extra && <span className="muted">{extra}</span>}</summary>{children}</details>
);

/** La setter marca acá si vino o no. Es el mismo dato que usa el closer y el show rate: no hay dos cuentas */
function Vino({ x, alMarcar }: { x: Llamada; alMarcar: () => Promise<void> }) {
  const [va, setVa] = useState(false), [mal, setMal] = useState<string | null>(null);
  const marcar = async (vino: "asistio" | "no_vino") => {
    setVa(true); setMal(null);
    const { error: e } = await llamar("resultado-llamada", { accion: "asistencia", cita_id: x.id, vino });
    if (e) setMal(e); else await alMarcar();
    setVa(false);
  };
  return (
    <span className="ev-vino" role="group" aria-label={`¿Vino ${x.nombre}?`}>
      <button type="button" disabled={va} aria-pressed={x.resultado === "asistio"} className="si" onClick={() => marcar("asistio")}>Vino</button>
      <button type="button" disabled={va} aria-pressed={x.resultado === "no_vino"} className="no" onClick={() => marcar("no_vino")}>No vino</button>
      {mal && <small className="cd-mal" role="alert">No se guardó: {mal}</small>}
    </span>
  );
}

export function EnVivo({ recarga, cargar }: { recarga: number; cargar: (x: Llamada) => void }) {
  const [v, setV] = useState<Vivo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [desfase, setDesfase] = useState(0); // reloj de la base menos el de este equipo
  const [tic, setTic] = useState(() => Date.now());
  const pedir = useCallback(async (recalcular: boolean) => {
    const { data, error } = await rpcReintento<Vivo>("control_en_vivo", { p_recalcular: recalcular });
    setErr(error?.message ?? null);
    if (data) { setV({ ...data, llamadas: sinBajas(data.llamadas), proximas: sinBajas(data.proximas), esperando: sinBajas(data.esperando) }); setDesfase(+new Date(data.ahora) - Date.now()); }
    setListo(true);
  }, []);
  useEffect(() => { pedir(recarga > 0); }, [recarga, pedir]);
  useEffect(() => {
    const pide = () => { if (document.visibilityState === "visible") pedir(false); };
    const a = setInterval(pide, 60_000), b = setInterval(() => setTic(Date.now()), 1000);
    document.addEventListener("visibilitychange", pide); // al volver a la pestaña no se espera al minuto
    return () => { clearInterval(a); clearInterval(b); document.removeEventListener("visibilitychange", pide); };
  }, [pedir]);

  if (!v) return err ? <p className="error" role="alert">No se pudo leer el tablero en vivo: {err}</p> : <div className="vacio">{listo ? "Sin acceso a esta sección." : "Cargando…"}</div>;

  const ahora = tic + desfase, min = (s: string | null) => (s ? (ahora - +new Date(s)) / 60e3 : Infinity);
  const edad = Math.max(min(v.lectura.at), min(v.foto)), vieja = edad > VIEJA;
  const t = v.tramos.find((x) => x.tramo === "dia" && x.clave === "Total"), s = v.tramos.find((x) => x.tramo === "sem" && x.clave === "Total");
  const asis = (x?: Tramo) => (x && x.asistio + x.no_vino ? x.asistio / (x.asistio + x.no_vino) : null);
  const frac = (x?: Tramo) => `${x?.asistio ?? 0} de ${(x?.asistio ?? 0) + (x?.no_vino ?? 0)}`;
  const esperando = v.esperando.filter((x) => +new Date(x.llamada) > ahora);
  const proximas = v.proximas.filter((x) => +new Date(x.inicio) > ahora);
  const sinResultado = v.llamadas.filter((x) => x.resultado === "sin_resultado");
  const urgente = [...esperando].sort((a, b) => +new Date(a.llamada) - +new Date(b.llamada))[0];
  const hoy = v.contacto.hoy, sem = v.contacto.sem, z = v.numeros, setter = v.rol === "setter";

  return (
    <>
      {err ? <p className="viejo" role="alert">No se pudo actualizar. Estás viendo los datos de las {hora(v.ahora)}.</p>
        : vieja ? <p className="viejo" role="alert">{v.lectura.at ? `Datos viejos: la última lectura buena de GHL fue ${cuando(v.lectura.at, ahora)}.` : "Todavía no hay ninguna lectura de GHL."} Hasta que vuelva, revisa directo en GHL.</p>
        : v.lectura.ok === false ? <p className="viejo" role="alert">Falló la última lectura de GHL. Se vuelve a intentar en un minuto.</p> : null}
      {!!v.lectura.etapas_nuevas?.length && <p className="viejo" role="alert">Hay etapas nuevas en GHL sin clasificar: {v.lectura.etapas_nuevas.join(", ")}. El tiempo de contacto puede estar incompleto.</p>}

      <section className={`ev-ahora ${esperando.length ? "mal" : sinResultado.length ? "ojo" : "bien"}`} aria-label="Qué atender ahora">
        {urgente ? <><h2>{plural(esperando.length, "lead espera", "leads esperan")} que lo{esperando.length === 1 ? "" : "s"} contacten</h2>
          <p>Empieza por <Nombre x={urgente} />: tiene la llamada {cuando(urgente.llamada, ahora)} con {urgente.closer}.</p></>
          : sinResultado.length ? <><h2>{plural(sinResultado.length, "llamada de hoy", "llamadas de hoy")} sin resultado</h2><p>Falta cargar si vinieron o no. Abre «Llamadas de hoy» y toca cada una.</p></>
          : <><h2>Nada pendiente ahora</h2><p>Todos los leads con llamada por venir están contactados.</p></>}
        <small>Lectura de GHL: {v.lectura.at ? `${hora(v.lectura.at)} · hace ${edad < 1 ? "menos de 1 min" : tiempo(Math.floor(edad))}` : "sin lecturas"}</small>
      </section>

      <div className="ev-cinco">
        <Kpi label="Agendas nuevas" value={num(z.nuevas)} sub="Calificadas que entraron hoy" />
        <Kpi label="Contactadas en 60 segundos" value={`${num(z.en60)} de ${num(z.nuevas)}`} ratio={z.nuevas ? z.en60 / z.nuevas : null} k="p" sub={<>{plural(z.contactadas, "contactada", "contactadas")} en total</>} />
        <Kpi label="Tiempo de contacto promedio" value={dura(hoy.promedio)} sub={<>{hoy.n ? <>{plural(hoy.n, "lead contactado", "leads contactados")} hoy · mediana {dura(hoy.mediana)}</> : "Nadie contactado hoy"}<br />7 días: {dura(sem.promedio)}</>} />
        <Kpi label="Triajes realizados" value={num(z.triajes)} sub={z.intentos ? `${plural(z.intentos, "intento", "intentos")} sin respuesta` : "Hoy"} />
        <Kpi label="Agendas confirmadas" value={`${num(z.confirmadas)} de ${num(z.hoy)}`} ratio={z.hoy ? z.confirmadas / z.hoy : null} k="p" sub="De las llamadas de hoy" />
        <Kpi label="Asistencias del día" value={`${num(t?.asistio ?? 0)} de ${num((t?.asistio ?? 0) + (t?.no_vino ?? 0))}`} ratio={asis(t)} k="p" sub={<>
          Show rate: <b>{pct(asis(t))}</b>{t?.sin_resultado ? <> · <span className="cd-falta">{num(t.sin_resultado)} sin marcar</span></> : null}<br />7 días: {pct(asis(s))} ({frac(s)})</>} />
      </div>

      <div className="ev-tres">
        <Desplegable titulo="Sin contactar" n={esperando.length} tono="cd-mal">
          {esperando.length ? <ol className="ev-li">{esperando.map((x) => { const m = min(x.entro), pronto = +new Date(x.llamada) - ahora < 864e5; return (
            <li key={x.id}>
              <strong className={m > META.alarma ? "cd-mal" : m > META.minutos ? "cd-falta" : "cd-ok"}>{reloj(ahora - +new Date(x.entro))}</strong>
              <div><Nombre x={x} /><small>Entró {cuando(x.entro, ahora)} · {x.closer}</small></div>
              <span className={pronto ? "cd-mal" : ""}><small>Llamada</small>{cuando(x.llamada, ahora)}</span>
            </li>); })}</ol> : <p className="nota">Todos los leads con llamada por venir están contactados.</p>}
          <p className="nota">Cuenta como contacto pasar la oportunidad a «Intento de Triaje» o «Llamada Confirmada» después de que entró. Solo agendas calificadas.{esperando.some((x) => x.nacio_en_intento) && " Por ahora los leads entran directo en «Intento de Triaje»: si alguien ya escribió y no movió la etapa, acá sigue como sin contactar."}</p>
        </Desplegable>
          <Desplegable titulo="Llamadas de hoy" n={v.llamadas.length} extra={sinResultado.length ? `${num(sinResultado.length)} sin resultado` : undefined}>
            {v.llamadas.length ? <ol className="ev-li">{v.llamadas.map((x) => (
              <li key={x.id}>
                <strong>{hora(x.inicio)}</strong>
                <div><Nombre x={x} /><small>{x.closer}</small></div>
                <div className="ev-fin">{setter ? (x.resultado === "por_venir" ? <span>Por venir</span> : <Vino x={x} alMarcar={() => pedir(true)} />)
                  : x.resultado === "por_venir" ? <span>Por venir</span>
                  : <button type="button" className={`ev-res ${RES[x.resultado][1]}`} onClick={() => cargar(x)} aria-label={`Cargar la llamada de ${x.nombre}`}>{x.cerro ? "Compró" : RES[x.resultado][0]}</button>}
                  {x.resultado !== "reprogramada" && <Meet url={v.meets?.[x.id]} nombre={x.nombre} inicio={x.inicio} />}</div>
              </li>))}</ol> : <p className="nota">Hoy no hay llamadas en el calendario.</p>}
          </Desplegable>
          <Desplegable titulo="Próximas" n={proximas.length} extra="Hoy y mañana">
            {proximas.length ? <ol className="ev-li">{proximas.map((x) => (
              <li key={x.id}>
                <strong>{cuando(x.inicio, ahora)}</strong>
                <div><Nombre x={x} /><small>{x.closer}</small></div>
                <div className="ev-fin"><span className={x.confirmada ? "cd-ok" : "cd-falta"}>{x.confirmada ? "Confirmada" : "Sin confirmar"}</span>
                  <Meet url={v.meets?.[x.id]} nombre={x.nombre} inicio={x.inicio} /></div>
              </li>))}</ol> : <p className="nota">Sin llamadas entre hoy y mañana.</p>}
          </Desplegable>
      </div>

      {!setter && <CalendarioClosers recarga={recarga} ahora={ahora} cargar={cargar} elegirCloser={v.rol === "manager"} />}
    </>
  );
}

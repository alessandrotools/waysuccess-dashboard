// 02-01-2027 (Agustín y Ale): las llamadas de todos los closers, como el calendario de GHL: día, semana y mes, con filtro por closer.
// Fuente: RPC control_calendario(desde, hasta): las citas de GHL que la base relee cada minuto. Hora de Chile.
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { rpcReintento } from "../../lib/supabase";
import { Seg, ghlContacto, num } from "../ui";
import { sinBajas, type Llamada } from "./ControlDiario";
import { MoverCita } from "../MoverCita";

interface Cita {
  id: string; contact_id: string; nombre: string; inicio: string; closer: string; ingresos: string | null; nicho: string | null; etapa: string | null; meet: string | null; telefono?: string | null; huso?: string | null; nota?: string | null;
  estado: Llamada["resultado"] | "cancelada"; confirmo: "equipo" | "whatsapp" | null; califica: boolean; llamada: Llamada | null;
}
interface DatosCal { ahora: string; lectura: string | null; closers: string[]; citas: Cita[] }
type Vista = "dia" | "semana" | "mes";

const TZ = "America/Santiago", HORA = 36e5, ALTO = 126; // cada llamada dura una hora; ALTO = píxeles por hora
// Un color fijo por closer, que no se repite con rojo, ámbar ni verde (en el tablero significan algo)
const COLOR: Record<string, string> = { Ale: "#22343b", Luca: "#1f66b0", Laura: "#a83a72", "Agustín": "#5a5f1e" };
const color = (c: string) => ({ "--c": COLOR[c] ?? "#5d7078" }) as CSSProperties;
const hora = (s: string) => new Date(s).toLocaleTimeString("es", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const hasta = (s: string) => hora(new Date(+new Date(s) + HORA).toISOString());
const enHoras = (s: string) => { const [h, m] = hora(s).split(":").map(Number); return h + m / 60; };
const diaDe = (s: string | number) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
// Las fechas sueltas se mueven a mediodía UTC, así no dependen del huso del equipo
const dt = (d: string) => new Date(`${d}T12:00:00Z`);
const mas = (d: string, n: number) => new Date(+dt(d) + n * 864e5).toISOString().slice(0, 10);
const lunes = (d: string) => mas(d, -((dt(d).getUTCDay() + 6) % 7));
const mesMas = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1, 12)).toISOString().slice(0, 10);
const txt = (d: string, o: Intl.DateTimeFormatOptions) => dt(d).toLocaleDateString("es", { ...o, timeZone: "UTC" });
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const factura = (s: string | null) => (s ?? "").replace(/\/Mes|USD/gi, "").replace(/\s+/g, " ").trim();
const fuera = (x: Cita) => x.estado === "cancelada" || x.estado === "reprogramada";

function estado(x: Cita): [string, string] {
  if (x.estado === "cancelada") return ["Cancelada", ""];
  if (x.estado === "reprogramada") return ["Reprogramada", ""];
  if (x.estado === "por_venir") return x.confirmo ? ["Confirmada", "cd-ok"] : ["Sin confirmar", "cd-falta"];
  if (x.estado === "en_curso") return ["En curso", ""];
  if (x.estado === "asistio") return [x.llamada?.cerro ? "Compró" : "Asistió", "cd-ok"];
  return x.estado === "no_vino" ? ["No vino", "cd-mal"] : ["Sin resultado", "cd-falta"];
}

/** Reparte en carriles las llamadas que se cruzan, para que queden una al lado de la otra y cada una en su horario */
function enCarriles(cs: Cita[]) {
  const orden = [...cs].sort((a, b) => +new Date(a.inicio) - +new Date(b.inicio) || a.closer.localeCompare(b.closer, "es")), out: { x: Cita; i: number; de: number }[] = [];
  let grupo: { x: Cita; i: number; de: number }[] = [], fines: number[] = [], fin = 0;
  const cerrar = () => { grupo.forEach((g) => { g.de = fines.length; }); out.push(...grupo); grupo = []; fines = []; };
  for (const x of orden) {
    const t = +new Date(x.inicio);
    if (t >= fin) cerrar();
    let i = fines.findIndex((f) => f <= t);
    if (i < 0) i = fines.length;
    fines[i] = t + HORA; fin = Math.max(fin, t + HORA); grupo.push({ x, i, de: 1 });
  }
  cerrar();
  return out;
}

/** Botón para entrar a la videollamada. Se ve hasta 3 horas después del inicio, por si la llamada se alarga. 02-01-2027 (Agustín) */
export function Meet({ url, nombre, inicio }: { url: string | null | undefined; nombre: string; inicio: string }) {
  if (+new Date(inicio) + 3 * HORA < Date.now()) return null;
  return url ? <a className="meet" href={url} target="_blank" rel="noreferrer" aria-label={`Entrar al Meet con ${nombre}`}>Entrar al Meet</a> : <span className="cal-e cd-falta">Sin enlace de Meet</span>;
}

function Tarjeta({ x, choca, cargar, mover, conCloser, amplia, pos }: { x: Cita; choca: boolean; cargar: (l: Llamada) => void; mover: (x: Cita) => void; conCloser: boolean; amplia: boolean; pos?: CSSProperties }) {
  const u = ghlContacto(x.contact_id), [t, cls] = estado(x), l = x.llamada;
  return (
    <article className={`cal-t ${fuera(x) ? "fuera" : ""} ${choca ? "choca" : ""}`} style={{ ...color(x.closer), ...pos }} title={pos ? `${hora(x.inicio)} a ${hasta(x.inicio)} · ${x.nombre} · ${x.closer} · ${t}${choca ? " · Se pisa con otra" : ""}${x.nota ? `\nNota: ${x.nota}` : ""}` : undefined}>
      <p className="cal-h"><b>{hora(x.inicio)} a {hasta(x.inicio)}</b>{conCloser && <span>{x.closer}</span>}</p>
      {u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre}</a> : <b>{x.nombre}</b>}
      {amplia && <small>{[x.nicho && !/^ninguno/i.test(x.nicho) ? x.nicho : "Fuera del nicho", factura(x.ingresos)].filter(Boolean).join(" · ")}</small>}
      {l && !fuera(x) ? <button type="button" className={`cal-e ${cls}`} onClick={() => cargar(l)} aria-label={`${t}. Cargar la llamada de ${x.nombre}`}>{t}</button> : <span className={`cal-e ${cls}`}>{t}</span>}
      {x.estado !== "cancelada" && <span className="cal-fila">{!fuera(x) && <Meet url={x.meet} nombre={x.nombre} inicio={x.inicio} />}
        <button type="button" className="cal-acc" onClick={() => mover(x)} aria-label={`${x.estado === "asistio" ? "Agendar segunda llamada con" : "Mover la llamada de"} ${x.nombre}`}>{x.estado === "asistio" ? "2.ª llamada" : "Mover"}{x.nota && pos && !amplia ? " · Nota" : ""}</button></span>}
      {x.nota && (!pos || amplia) && <p className="cal-nota"><b>Nota:</b> {x.nota}</p>}
      {!x.califica && !fuera(x) && <span className="cal-e cd-mal">No califica</span>}
      {choca && <span className="cal-e cd-mal">Se pisa con otra</span>}
    </article>
  );
}

export function CalendarioClosers({ recarga, ahora, cargar, elegirCloser }: { recarga: number; ahora: number; cargar: (x: Llamada) => void; elegirCloser: boolean }) {
  const [movida, setMovida] = useState<Cita | null>(null);
  const [n, setN] = useState(0); // después de mover se vuelve a leer
  const [vista, setVista] = useState<Vista>(() => { const v = localStorage.getItem("cal-vista"); return v === "dia" || v === "semana" || v === "mes" ? v : matchMedia("(max-width: 900px)").matches ? "dia" : "semana"; });
  const [fijo, setFijo] = useState<string | null>(null); // null = hoy; así pasa solo de día a la medianoche
  const [solo, setSolo] = useState<string[]>([]); // vacío = todos
  const [verFuera, setVerFuera] = useState(false);
  const [d, setD] = useState<(DatosCal & { mes: string }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fono, setFono] = useState(() => matchMedia("(max-width: 900px)").matches);
  useEffect(() => { const m = matchMedia("(max-width: 900px)"), f = () => setFono(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  useEffect(() => { localStorage.setItem("cal-vista", vista); }, [vista]);

  const hoy = diaDe(ahora), dia = fijo ?? hoy, mes = `${dia.slice(0, 7)}-01`, desde = lunes(mes), fondo = mas(desde, 41);
  const pedir = useCallback(async (recalcular: boolean, vivo: () => boolean) => {
    const { data, error } = await rpcReintento<DatosCal>("control_calendario", { p_desde: desde, p_hasta: fondo, p_recalcular: recalcular });
    if (!vivo()) return;
    setErr(error?.message ?? null);
    if (data) setD({ ...data, citas: sinBajas(data.citas), mes: desde });
  }, [desde, fondo]);
  useEffect(() => {
    let v = true; const vivo = () => v;
    pedir(recarga + n > 0, vivo);
    const pide = () => { if (document.visibilityState === "visible") pedir(false, vivo); }, a = setInterval(pide, 60_000);
    document.addEventListener("visibilitychange", pide);
    return () => { v = false; clearInterval(a); document.removeEventListener("visibilitychange", pide); };
  }, [pedir, recarga, n]);

  const listo = d?.mes === desde; // al cambiar de mes no se muestran los datos del anterior
  const todas = useMemo(() => (listo && d ? d.citas : []), [d, listo]);
  const closers = useMemo(() => [...new Set([...(d?.closers ?? []), ...todas.filter((x) => !fuera(x)).map((x) => x.closer)])].sort((a, b) => a.localeCompare(b, "es")), [d, todas]);
  const activos = d?.closers ?? []; // el filtro ofrece solo a quienes tienen llamadas por venir; las pasadas de quien ya no está siguen en «Todos»
  const choques = useMemo(() => { // mismo closer, dos llamadas a menos de una hora
    const s = new Set<string>(), v = todas.filter((x) => !fuera(x));
    for (const a of v) for (const b of v) if (a.id < b.id && a.closer === b.closer && Math.abs(+new Date(a.inicio) - +new Date(b.inicio)) < HORA) { s.add(a.id); s.add(b.id); }
    return s;
  }, [todas]);
  const ini = vista === "dia" ? dia : vista === "semana" ? lunes(dia) : mes, fin = vista === "dia" ? dia : vista === "semana" ? mas(ini, 6) : mas(mesMas(mes, 1), -1);
  const enRango = todas.filter((x) => { const k = diaDe(x.inicio); return k >= ini && k <= fin; });
  const delFiltro = enRango.filter((x) => !solo.length || solo.includes(x.closer));
  const visibles = delFiltro.filter((x) => verFuera || !fuera(x)), vivas = delFiltro.filter((x) => !fuera(x)), ocultas = delFiltro.length - vivas.length;
  const porVenir = vivas.filter((x) => x.estado === "por_venir"), conf = porVenir.filter((x) => x.confirmo).length, pisan = porVenir.filter((x) => choques.has(x.id));
  const de = (k: string) => visibles.filter((x) => diaDe(x.inicio) === k);
  const pasar = (n: number) => setFijo(vista === "mes" ? mesMas(mes, n) : mas(dia, vista === "semana" ? 7 * n : n));
  const abrir = (k: string) => { setFijo(k === hoy ? null : k); setVista("dia"); };
  const titulo = vista === "dia" ? may(txt(dia, { weekday: "long", day: "numeric", month: "long" })) : vista === "mes" ? may(txt(mes, { month: "long", year: "numeric" }))
    : ini.slice(0, 7) === fin.slice(0, 7) ? `${+ini.slice(8)} al ${+fin.slice(8)} de ${txt(fin, { month: "long" })}` : `${+ini.slice(8)} de ${txt(ini, { month: "long" })} al ${+fin.slice(8)} de ${txt(fin, { month: "long" })}`;
  const tarjeta = (x: Cita, conCloser: boolean, amplia: boolean) => <Tarjeta key={x.id} x={x} choca={choques.has(x.id) && !fuera(x)} cargar={cargar} mover={setMovida} conCloser={conCloser} amplia={amplia} />;

  // Escala de tiempo real: la de 14:30 empieza en la mitad de las 14 y termina en la mitad de las 15. Las que se cruzan van lado a lado
  const grilla = (cols: { k: string; cab: ReactNode; cs: Cita[]; hoy: boolean }[], conCloser: boolean) => {
    const hs = cols.flatMap((c) => c.cs.map((x) => enHoras(x.inicio))), a = Math.floor(Math.min(10, ...hs)), b = Math.ceil(Math.max(20, ...hs.map((h) => h + 1))), ya = enHoras(new Date(ahora).toISOString());
    const puestas = cols.map((c) => enCarriles(c.cs)), carriles = puestas.map((p) => Math.max(1, ...p.map((q) => q.de)));
    const ancho = conCloser ? carriles.map((n, i) => `minmax(${puestas[i].length ? n * 124 : 64}px, ${puestas[i].length ? n : 0.6}fr)`).join(" ") : carriles.map((n) => `minmax(${n * 170}px, 1fr)`).join(" ");
    return (
      <div className="cal-caja" tabIndex={0} aria-label="Horarios"><div className="cal-g" style={{ gridTemplateColumns: `54px ${ancho}`, "--alto": `${ALTO}px` } as CSSProperties}>
        <span className="cal-esq" />{cols.map((c) => <div key={c.k} className={`cal-c ${c.hoy ? "hoy" : ""}`}>{c.cab}</div>)}
        <div className="cal-horas" style={{ height: (b - a) * ALTO }}>{Array.from({ length: b - a }, (_, i) => <span key={i} style={{ top: i * ALTO }}>{a + i}:00</span>)}</div>
        {cols.map((c, n) => <div key={c.k} className={`cal-b ${c.hoy ? "hoy" : ""}`} style={{ height: (b - a) * ALTO }}>
          {puestas[n].map(({ x, i, de }) => <Tarjeta key={x.id} x={x} choca={choques.has(x.id) && !fuera(x)} cargar={cargar} mover={setMovida} conCloser={conCloser} amplia={!conCloser}
            pos={{ position: "absolute", top: (enHoras(x.inicio) - a) * ALTO + 1, height: ALTO - 3, left: `calc(${(i / de) * 100}% + 2px)`, width: `calc(${100 / de}% - 4px)` }} />)}
          {c.hoy && ya >= a && ya <= b && <i className="cal-ahora" style={{ top: (ya - a) * ALTO }} />}
        </div>)}
      </div></div>
    );
  };
  const lista = (cs: Cita[]) => <div className="cal-l">{cs.map((x) => tarjeta(x, true, true))}</div>;
  const columnas = closers.filter((c) => (!solo.length || solo.includes(c)) && (solo.includes(c) || (d?.closers ?? []).includes(c) || visibles.some((x) => x.closer === c)));

  return (
    <section className="panel cal" aria-label="Calendario de los closers">
      <header className="cal-cab">
        <div className="cal-nav">
          <button type="button" className="btn-filtros" onClick={() => pasar(-1)} aria-label="Anterior">‹</button>
          <button type="button" className="btn-filtros" onClick={() => setFijo(null)} disabled={fijo == null}>Hoy</button>
          <button type="button" className="btn-filtros" onClick={() => pasar(1)} aria-label="Siguiente">›</button>
          <h2>{titulo}</h2>
        </div>
        <Seg label="Vista del calendario" value={vista} onChange={setVista} options={[["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"]] as const} />
      </header>
      {activos.length > 1 && <div className="cal-f" role="group" aria-label="Filtrar por closer">
        <button type="button" aria-pressed={!solo.length} onClick={() => setSolo([])}>Todos</button>
        {activos.map((c) => <button key={c} type="button" style={color(c)} aria-pressed={solo.includes(c)} onClick={() => setSolo(solo.includes(c) ? solo.filter((x) => x !== c) : [...solo, c])}><i />{c} <span>{num(enRango.filter((x) => x.closer === c && !fuera(x)).length)}</span></button>)}
      </div>}
      {err && <p className="viejo" role="alert">{listo ? "No se pudo actualizar el calendario. Estás viendo la última lectura." : `No se pudo leer el calendario: ${err}`}</p>}
      {listo ? <>
        <p className="cal-r">
          {porVenir.length ? <><b>{num(porVenir.length)} por venir:</b> <span className="cd-ok">{num(conf)} {conf === 1 ? "confirmada" : "confirmadas"}</span> y <span className="cd-falta">{num(porVenir.length - conf)} sin confirmar</span>.</> : vivas.length ? <b>{num(vivas.length)} {vivas.length === 1 ? "llamada" : "llamadas"}, ninguna por venir.</b> : <b>Sin llamadas.</b>}
          {!!pisan.length && <span className="cd-mal"> {num(pisan.length)} se pisan con otra del mismo closer.</span>}
          {ocultas > 0 && <button type="button" className="link" onClick={() => setVerFuera(!verFuera)}>{verFuera ? "Ocultar" : "Ver"} {num(ocultas)} {ocultas === 1 ? "cancelada o reprogramada" : "canceladas o reprogramadas"}</button>}
        </p>
        {vista === "mes" ? <div className="cal-m">
          {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((x) => <span key={x} className="cal-dn">{x}</span>)}
          {Array.from({ length: Math.ceil((Math.round((+dt(fin) - +dt(desde)) / 864e5) + 1) / 7) * 7 }, (_, i) => mas(desde, i)).map((k) => { const cs = de(k), tope = cs.length > 5 ? 4 : 5; return k < ini || k > fin ? <div key={k} className="cal-d otro" /> : (
            <div key={k} className={`cal-d ${k === hoy ? "hoy" : ""}`}>
              <button type="button" className="cal-n" onClick={() => abrir(k)} aria-label={`${txt(k, { day: "numeric", month: "long" })}: ${cs.length} llamadas. Abrir el día`}>{+k.slice(8)}{fono && cs.length > 0 && <em>{cs.length}</em>}</button>
              {fono ? <span className="cal-p">{cs.map((x) => <i key={x.id} style={color(x.closer)} />)}</span> : <>
                {cs.slice(0, tope).map((x) => { const [t] = estado(x); return <a key={x.id} className={`cal-x ${fuera(x) ? "fuera" : ""} ${x.estado === "por_venir" && !x.confirmo ? "sin" : ""}`} style={color(x.closer)} href={ghlContacto(x.contact_id) ?? undefined} target="_blank" rel="noreferrer" title={`${hora(x.inicio)} · ${x.nombre} · ${x.closer} · ${t}`}><b>{hora(x.inicio)}</b> {x.nombre}</a>; })}
                {cs.length > tope && <button type="button" className="link" onClick={() => abrir(k)}>{cs.length - tope} más</button>}
              </>}
            </div>); })}
        </div>
          : vista === "dia" ? (fono ? lista(visibles) : columnas.length ? grilla(columnas.map((c) => ({ k: c, cs: visibles.filter((x) => x.closer === c), hoy: dia === hoy, cab: <b className="cal-quien" style={color(c)}><i />{c}</b> })), false) : null)
          : fono ? Array.from({ length: 7 }, (_, i) => mas(ini, i)).filter((k) => de(k).length).map((k) => <div key={k} className="cal-ld"><h3>{k === hoy ? "Hoy, " : ""}{k === hoy ? txt(k, { weekday: "long", day: "numeric" }) : may(txt(k, { weekday: "long", day: "numeric" }))}</h3>{lista(de(k))}</div>)
          : grilla(Array.from({ length: 7 }, (_, i) => mas(ini, i)).map((k) => ({ k, cs: de(k), hoy: k === hoy, cab: <button type="button" className="cal-dia" onClick={() => abrir(k)}><span>{may(txt(k, { weekday: "short" }))}</span><b>{+k.slice(8)}</b></button> })), true)}
        {vista === "mes" && !fono && <p className="nota">Con borde punteado: falta confirmar. Toca el número del día para abrirlo.</p>}
      </> : !err && <div className="vacio">Cargando el calendario…</div>}
      {movida && <MoverCita x={movida} closers={elegirCloser ? ["Luca", "Ale", "Agustín"] : null} onClose={() => setMovida(null)} alMover={() => setN((k) => k + 1)} />}
    </section>
  );
}

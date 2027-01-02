// 02-01-2027 (Agustín): el closer mueve sus llamadas desde el calendario, sin pedírselo a nadie (función mover-cita).
// Si la llamada ya se hizo, se agenda una segunda y la primera conserva su asistencia. Al lead no le llega ningún aviso: acá sale el mensaje listo.
import { useEffect, useState } from "react";
import { llamar } from "../lib/fathom";
import { diaDe, diaLargo, horaDe, instante, wa } from "../lib/chile";
import { Modal } from "./Modal";
import { Pregunta } from "./ResultadoLlamada";

export interface CitaMover { id: string; nombre: string; inicio: string; closer: string; estado: string; telefono?: string | null; huso?: string | null; nota?: string | null }
interface Dia { closer: string; libres: string[]; llamadas: { hora: string; nombre: string }[] }
interface Listo { inicio: string; closer: string; meet: string | null; segunda: boolean }

function mensaje(x: CitaMover, l: Listo) {
  let tz = x.huso || "America/Santiago";
  try { new Intl.DateTimeFormat("es", { timeZone: tz }); } catch { tz = "America/Santiago"; }
  const t = new Date(l.inicio), dia = t.toLocaleDateString("es", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).replace(",", ""), hora = t.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).toLowerCase();
  const zona = new Intl.DateTimeFormat("es", { timeZone: tz, timeZoneName: "longGeneric" }).formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "hora de Chile";
  return `Hola ${x.nombre.split(" ")[0]}, te confirmo nuestra llamada: ${dia} a las ${hora} (${zona}).${l.meet ? `\n\nEntra por acá: ${l.meet}` : ""}`;
}

export function MoverCita({ x, closers, onClose, alMover }: { x: CitaMover; closers: string[] | null; onClose: () => void; alMover: () => void }) {
  const hoy = diaDe(Date.now()), paso = +new Date(x.inicio) < Date.now();
  const [dia, setDia] = useState(paso ? hoy : diaDe(x.inicio));
  const [hora, setHora] = useState("");
  const [closer, setCloser] = useState(x.closer);
  const [nota, setNota] = useState(x.nota ?? "");
  const [hablaron, setHablaron] = useState<boolean | null>(x.estado === "asistio" ? true : !paso || x.estado === "no_vino" ? false : null);
  const [d, setD] = useState<(Dia & { k: string }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [choca, setChoca] = useState<string | null>(null);
  const [va, setVa] = useState(false);
  const [listo, setListo] = useState<Listo | null>(null);
  const [copiado, setCopiado] = useState(false);
  const k = `${dia}|${closer}`;
  useEffect(() => {
    let v = true;
    llamar<Dia>("mover-cita", { accion: "dia", cita_id: x.id, dia, closer }).then(({ data, error }) => { if (!v) return; if (data) setD({ ...data, k: `${dia}|${closer}` }); else setErr(error); });
    return () => { v = false; };
  }, [dia, closer, x.id]);
  const pedir = async (cuerpo: Record<string, unknown>) => { setVa(true); setErr(null); const r = await llamar<Listo & { choca?: string }>("mover-cita", { cita_id: x.id, ...cuerpo }); setVa(false); if (r.error) setErr(r.error); return r.data; };
  const mover = async (forzar: boolean) => {
    const inicio = instante(dia, hora);
    if (hablaron == null) { setErr("Marca si ya hablaron en esta llamada."); return; }
    if (!inicio) { setErr("Elige la hora."); return; }
    const r = await pedir({ accion: "mover", inicio, closer, nota: nota.trim() === (x.nota ?? "") && !hablaron ? "" : nota, segunda: hablaron, forzar });
    if (!r) return;
    if (r.choca) { setChoca(r.choca); return; }
    setListo(r); alMover();
  };
  const elegir = (h: string) => { setHora(h); setChoca(null); setErr(null); };

  if (listo) {
    const m = mensaje(x, listo), w = wa(x.telefono, m);
    return (
      <Modal titulo={listo.segunda ? "Segunda llamada agendada" : "Llamada movida"} sub={<><b>{x.nombre}</b> · {diaLargo(diaDe(listo.inicio))}, {horaDe(listo.inicio)} de Chile, con {listo.closer}</>} onClose={onClose}>
        <div className="rl">
          <p className="rl-aviso"><b>Falta avisarle.</b> GHL no le manda la hora nueva ni recordatorios. Este mensaje ya tiene su hora local{listo.meet ? " y el enlace" : ""}:</p>
          {!listo.meet && <p className="error" role="alert">GHL todavía no dio el enlace de Meet. Búscalo en el calendario en un minuto antes de escribirle.</p>}
          <p className="rl-msj">{m}</p>
          <div className="rl-pie">{w && <a className="bt fuerte" href={w} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}<button type="button" className="bt" onClick={() => navigator.clipboard.writeText(m).then(() => setCopiado(true), () => setErr("No se pudo copiar: selecciona el texto."))}>{copiado ? "Copiado" : "Copiar mensaje"}</button></div>
          {err && <p className="error" role="alert">{err}</p>}
        </div>
      </Modal>
    );
  }
  const cargado = d?.k === k;
  return (
    <Modal titulo={hablaron ? "Agendar segunda llamada" : "Mover llamada"} sub={<><b>{x.nombre}</b> · {paso ? "fue" : "está"} {diaLargo(diaDe(x.inicio))}, {horaDe(x.inicio)}</>} onClose={onClose}>
      <form className="rl" onSubmit={(e) => { e.preventDefault(); mover(!!choca); }}>
        {paso && x.estado !== "asistio" && x.estado !== "no_vino" && <Pregunta t="¿Ya hablaron en esta llamada?"><div className="rl-op dos"><button type="button" aria-pressed={hablaron === true} onClick={() => setHablaron(true)}>Sí, es una segunda llamada</button><button type="button" aria-pressed={hablaron === false} onClick={() => setHablaron(false)}>No, cámbiala de hora</button></div></Pregunta>}
        <div className="rl-dos"><label>Día<input type="date" required min={hoy} value={dia} onChange={(e) => { if (e.target.value) { setDia(e.target.value); setHora(""); setChoca(null); } }} /></label>
          <label>Hora de Chile<input type="time" required value={hora} onChange={(e) => elegir(e.target.value)} /></label>
          {closers && <label className="ancho">Con quién<select value={closer} onChange={(e) => { setCloser(e.target.value); setChoca(null); }}>{[...new Set([x.closer, ...closers])].map((c) => <option key={c}>{c}</option>)}</select></label>}</div>
        {cargado ? <>
          {d!.libres.length > 0 && <Pregunta t="Turnos libres"><div className="rl-op horas">{d!.libres.map((h) => <button key={h} type="button" aria-pressed={hora === h} onClick={() => elegir(h)}>{h}</button>)}</div></Pregunta>}
          <p className="nota">{d!.llamadas.length ? <>{closer} ya tiene ese día: {d!.llamadas.map((l) => `${l.hora} ${l.nombre}`).join(" · ")}.</> : `${closer} no tiene otras llamadas ese día.`}</p>
        </> : !err && <p className="nota">Buscando turnos…</p>}
        <label>Nota para esa llamada<textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Qué hay que tener listo o pedirle" /></label>
        {choca && <p className="error" role="alert">{choca} ¿La dejas igual?</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="rl-pie"><button className="primary" disabled={va}>{va ? "Guardando…" : choca ? "Sí, dejarla igual" : hablaron ? "Agendar" : "Mover"}</button>
          {!paso && nota.trim() !== (x.nota ?? "") && <button type="button" className="bt" disabled={va} onClick={async () => { if (await pedir({ accion: "nota", nota })) { alMover(); onClose(); } }}>Guardar solo la nota</button>}</div>
      </form>
    </Modal>
  );
}

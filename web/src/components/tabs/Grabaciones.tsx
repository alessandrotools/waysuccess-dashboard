// 29-12-2026 (Agustín): todas las llamadas grabadas con Fathom, por closer, con video y transcripción. Fuente: RPC com_grabaciones.
import { useEffect, useMemo, useState } from "react";
import { rpcReintento, supabase } from "../../lib/supabase";
import { addDays, iso } from "../../lib/format";
import { Panel, Seg, Tabla, ghlContacto, num, pct } from "../ui";

export interface Grabacion { id: string; persona: string; titulo: string | null; share_url: string | null; inicio: string; contact_id: string | null; cita_id: string | null; estado: string; texto: boolean; minutos: number | null; nombre: string | null }
interface Falta { id: string; contact_id: string | null; nombre: string; inicio: string; closer: string }
interface Conexion { persona: string; conectado: string | null; token: string | null; ultima: string | null; asistidas: number; grabadas: number }
export interface DatosGrabaciones { todo: boolean; grabaciones: Grabacion[]; faltan: Falta[]; closers: Conexion[] }
interface Texto { resumen: string | null; transcript: { speaker?: { display_name?: string }; text: string; timestamp: string }[] | null }

const TZ = "America/Santiago";
const fh = (s: string | null) => (s ? new Date(s).toLocaleString("es", { timeZone: TZ, day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const Lead = ({ id, nombre }: { id: string | null; nombre: string | null }) => { const u = ghlContacto(id); return u ? <a href={u} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{nombre || "—"}</a> : <>{nombre || "—"}</>; };
const enlace = (t: string) => `${location.origin}/#fathom=${t}`;

export function Grabaciones({ dia, reloadKey }: { dia: string; reloadKey: number }) {
  const [dias, setDias] = useState<"7" | "30">("7");
  const [closer, setCloser] = useState("");
  const [d, setD] = useState<DatosGrabaciones | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [abierta, setAbierta] = useState<Grabacion | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    rpcReintento<DatosGrabaciones>("com_grabaciones", { p_from: iso(addDays(new Date(`${dia}T12:00:00`), -(Number(dias) - 1))), p_to: dia }).then(({ data, error }) => { if (vivo) { setErr(error?.message ?? null); if (data) setD(data); } });
    return () => { vivo = false; };
  }, [dia, dias, reloadKey, n]);
  const con = useMemo(() => (d?.grabaciones ?? []).filter((x) => x.estado !== "sin_lead" && (!closer || x.persona === closer)), [d, closer]);
  const otras = (d?.grabaciones ?? []).filter((x) => x.estado === "sin_lead" && (!closer || x.persona === closer));
  const faltan = (d?.faltan ?? []).filter((x) => !closer || x.closer === closer);
  const copiar = async (c: Conexion) => {
    setErr(null);
    let t = c.token;
    if (!t) {
      const { data, error } = await supabase.rpc("com_fathom_enlace", { p_persona: c.persona });
      if (error) { setErr(error.message); return; }
      t = data as string;
      setN((x) => x + 1);
    }
    try { await navigator.clipboard.writeText(enlace(t)); setCopiado(c.persona); setTimeout(() => setCopiado(null), 2500); } catch { prompt("Copiá el enlace:", enlace(t)); }
  };
  if (!d) return <div className="vacio">{err ? `Error: ${err}` : "Cargando…"}</div>;
  return (
    <>
      <div className="gr-filtros">
        <Seg label="Período" value={dias} onChange={setDias} options={[["7", "7 días"], ["30", "30 días"]] as const} />
        <select value={closer} onChange={(e) => setCloser(e.target.value)} aria-label="Closer"><option value="">Todos los closers</option>{d.closers.map((c) => <option key={c.persona}>{c.persona}</option>)}</select>
      </div>
      {err && <p className="error">Error: {err}</p>}
      <Panel titulo="Fathom de cada closer" extra={<span className="muted">Mandale a cada uno su enlace. Sirve una vez y vence en 14 días</span>}>
        <Tabla rows={d.closers} porPagina={12} vacio="Sin closers con llamadas en este período" cols={[
          { k: "c", label: "Closer", align: "l", get: (x) => x.persona },
          { k: "e", label: "Fathom", align: "l", get: (x) => (x.conectado ? <span className="cd-ok">Conectado</span> : <span className="cd-falta">Sin conectar</span>) },
          { k: "u", label: "Última grabación", get: (x) => fh(x.ultima) },
          { k: "g", label: "Asistidas con grabación", get: (x) => (x.asistidas ? <span className={x.grabadas < x.asistidas ? "cd-mal" : "cd-ok"}>{pct(x.grabadas / x.asistidas)} <span className="muted">{x.grabadas}/{x.asistidas}</span></span> : "—") },
          ...(d.todo ? [{ k: "l", label: "Enlace para conectar", get: (x: Conexion) => <button className="link" onClick={() => copiar(x)}>{copiado === x.persona ? "Copiado" : x.token ? "Copiar enlace" : x.conectado ? "Crear otro" : "Crear y copiar"}</button> }] : []),
        ]} />
      </Panel>
      <Panel titulo={`Llamadas grabadas · ${con.length}`} extra={<span className="muted">Tocá una para leer la transcripción</span>}>
        <Tabla rows={con} porPagina={20} onRow={setAbierta} buscar={(x) => `${x.nombre ?? ""} ${x.persona} ${x.titulo ?? ""}`} vacio="Todavía no llegó ninguna grabación" cols={[
          { k: "f", label: "Llamada", align: "l", get: (x) => fh(x.inicio) },
          { k: "n", label: "Lead", align: "l", get: (x) => <Lead id={x.contact_id} nombre={x.nombre} /> },
          { k: "c", label: "Closer", align: "l", get: (x) => x.persona },
          { k: "m", label: "Duración", get: (x) => (x.minutos == null ? "—" : `${num(x.minutos)} min`) },
          { k: "t", label: "Transcripción", get: (x) => (x.texto ? "Leer" : <span className="cd-falta">No llegó</span>) },
          { k: "v", label: "Video", get: (x) => (x.share_url ? <a href={x.share_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Ver</a> : "—") },
        ]} />
        {otras.length > 0 && <p className="nota">Hay {otras.length} {otras.length === 1 ? "reunión" : "reuniones"} más sin un lead asociado. De esas no se guarda ni el video ni el texto.</p>}
      </Panel>
      {faltan.length > 0 && <Panel titulo={`Asistieron y no hay grabación · ${faltan.length}`}>
        <Tabla rows={faltan} porPagina={10} buscar={(x) => `${x.nombre} ${x.closer}`} cols={[
          { k: "f", label: "Llamada", align: "l", get: (x) => fh(x.inicio) },
          { k: "n", label: "Lead", align: "l", get: (x) => <Lead id={x.contact_id} nombre={x.nombre} /> },
          { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
        ]} />
      </Panel>}
      {abierta && <Transcripcion x={abierta} onClose={() => setAbierta(null)} />}
    </>
  );
}

function Transcripcion({ x, onClose }: { x: Grabacion; onClose: () => void }) {
  const [t, setT] = useState<Texto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let vivo = true;
    rpcReintento<Texto>("com_grabacion_texto", { p_id: x.id }).then(({ data, error }) => { if (vivo) { setT(data ?? { resumen: null, transcript: null }); setErr(error?.message ?? null); } });
    return () => { vivo = false; };
  }, [x.id]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const lineas = (t?.transcript ?? []).filter((l) => !q || l.text.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer cp" role="dialog" aria-label="Transcripción">
        <header><div><h2>{x.persona} con {x.nombre || "—"}</h2><p className="muted">{fh(x.inicio)}{x.minutos != null && ` · ${num(x.minutos)} min`}{x.share_url && <> · <a href={x.share_url} target="_blank" rel="noreferrer">Ver video</a></>}</p></div><button className="link" onClick={onClose}>Cerrar</button></header>
        {err && <p className="error">Error: {err}</p>}
        {!t ? <p className="muted">Cargando…</p> : !t.transcript?.length ? <p className="muted">Fathom no mandó la transcripción de esta llamada.</p> : <>
          <input className="buscar" placeholder="Buscar en la llamada: precio, socio, pensarlo…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="gr-texto">{lineas.map((l, i) => <p key={i}><span className="muted">{l.timestamp}</span> <b>{l.speaker?.display_name ?? "—"}:</b> {l.text}</p>)}{!lineas.length && <p className="muted">No aparece en la llamada.</p>}</div>
        </>}
      </div>
    </div>
  );
}

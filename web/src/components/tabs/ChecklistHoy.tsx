// 02-01-2027 (Agustín): los seguimientos son un checklist del día. Qué leads hay que hablar hoy, qué se sabe de cada uno y qué pasó al contactarlo.
// Fuente: RPC checklist_seguimiento(). Cada tilde guarda en GHL la próxima fecha y la nota (función seguimientos).
import { useCallback, useEffect, useState } from "react";
import { rpcReintento } from "../../lib/supabase";
import { llamar } from "../../lib/fathom";
import { useTier } from "../../lib/oferta";
import { diaDe, diasHasta, enDias, wa } from "../../lib/chile";
import { ChipTier, fecha, ghlContacto, num } from "../ui";
import { Modal } from "../Modal";
import { Cuando, FormResultado, Pregunta } from "../ResultadoLlamada";

type Como = "hablamos" | "escribi" | "no_respondio";
interface Fila {
  id: string; contact_id: string; nombre: string | null; telefono: string | null; closer: string; etapa: string; motivo: string | null; proximo: string | null; cita: string | null; ultima_llamada: string | null; oferta: string | null;
  negocio: string | null; facturacion: string | null; resumen: string | null; ultimo: { dia: string; como: Como; nota: string | null } | null; sin_respuesta: number; hecho: { como: Como; nota: string | null; proximo: string | null } | null;
}
interface Datos { dia: string; yo: string | null; filas: Fila[]; luego: Record<string, { p3_sin_fecha: number; con_fecha: number }> | null }
const COMO: [Como, string][] = [["hablamos", "Hablamos"], ["escribi", "Le escribí"], ["no_respondio", "No respondió"]];
const dijo = Object.fromEntries(COMO) as Record<Como, string>;
const nivelDe = (e: string) => (/^P[135]/.exec(e)?.[0] ?? (/^Reserva/.test(e) ? "Reserva" : e));
const TOPE = 12;

function grupoDe(x: Fila, hoy: string) { const p = x.proximo?.slice(0, 10); return p && p < hoy ? "vencidos" : p ? "hoy" : /^(P5|Reserva)/.test(x.etapa) ? "calientes" : "futuro"; }
const GRUPOS = [["vencidos", "Atrasados", "Tenían fecha y ya pasó"], ["hoy", "Para hoy", "Quedaron en hablar hoy"], ["calientes", "P5 sin fecha", "Pueden comprar este mes y nadie les puso fecha"], ["futuro", "P3 para reactivar", "10 por día, los que llevan más tiempo sin fecha"]] as const;

export function ChecklistHoy({ closer, ids, setCloser }: { closer: string; ids: Set<string> | null; setCloser: (c: string) => void }) {
  const [d, setD] = useState<Datos | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [todo, setTodo] = useState<Fila | null>(null);
  const [mas, setMas] = useState<string[]>([]);
  const tierDe = useTier();
  const pedir = useCallback(async () => { const { data, error } = await rpcReintento<Datos>("checklist_seguimiento"); setErr(error?.message ?? null); if (data) setD(data); }, []);
  useEffect(() => {
    pedir();
    const pide = () => { if (document.visibilityState === "visible") pedir(); }, id = setInterval(pide, 60_000);
    document.addEventListener("visibilitychange", pide);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", pide); };
  }, [pedir]);
  if (!d) return err ? <p className="error" role="alert">No se pudo leer el checklist: {err}</p> : <div className="vacio">Cargando el checklist…</div>;

  const porTier = d.filas.filter((x) => !ids || ids.has(x.id));
  const filas = porTier.filter((x) => closer === "Todos" || x.closer === closer), faltan = filas.filter((x) => !x.hecho), hechos = filas.filter((x) => x.hecho);
  const closers = [...new Set(d.filas.map((x) => x.closer))].sort((a, b) => a.localeCompare(b, "es"));
  const marcar = (id: string, hecho: Fila["hecho"]) => { setD({ ...d, filas: d.filas.map((x) => (x.id === id ? { ...x, hecho } : x)) }); setAbierta(null); };
  const deshacer = async (x: Fila) => { const antes = x.hecho; marcar(x.id, null); const { error } = await llamar("seguimientos", { accion: "deshacer", id: x.id }); setErr(error); if (error) marcar(x.id, antes); };
  const espera = Object.entries(d.luego ?? {}).filter(([c]) => closer === "Todos" || c === closer).reduce((t, [, v]) => ({ a: t.a + (v.p3_sin_fecha ?? 0), b: t.b + (v.con_fecha ?? 0) }), { a: 0, b: 0 });

  return (
    <div className="ck">
      <section className={`ck-av ${filas.length && !faltan.length ? "bien" : ""}`} aria-label="Avance de hoy">
        <div><h2>{!filas.length ? "Nadie para contactar hoy" : faltan.length ? `${d.yo ? "Te faltan" : "Faltan"} ${num(faltan.length)} de ${num(filas.length)}` : `Listo: ${num(filas.length)} de ${num(filas.length)}`}</h2>
          <progress max={filas.length || 1} value={hechos.length} aria-label={`${hechos.length} de ${filas.length} hechos`} /></div>
        {closers.length > 1 && <ul>{closers.map((c) => { const xs = porTier.filter((x) => x.closer === c); return <li key={c}><button type="button" aria-pressed={closer === c} onClick={() => setCloser(closer === c ? "Todos" : c)}>{c} <b>{xs.filter((x) => x.hecho).length} de {xs.length}</b></button></li>; })}</ul>}
      </section>
      {err && <p className="error" role="alert">{err}</p>}
      {GRUPOS.map(([k, t, sub]) => {
        const xs = faltan.filter((x) => grupoDe(x, d.dia) === k), ver = mas.includes(k) ? xs : xs.slice(0, TOPE);
        return xs.length ? <section key={k} className="panel ck-g" aria-label={t}><header><h3>{t} <b className={k === "vencidos" ? "cd-mal" : ""}>{num(xs.length)}</b></h3><span className="muted">{sub}</span></header>
          <ul>{ver.map((x) => <Lead key={x.id} x={x} hoy={d.dia} conCloser={closer === "Todos" && closers.length > 1} tier={tierDe(x.contact_id)} abierta={abierta === x.id} abrir={() => setAbierta(abierta === x.id ? null : x.id)} alMarcar={(h) => marcar(x.id, h)} verTodo={() => setTodo(x)} />)}</ul>
          {xs.length > ver.length && <button type="button" className="link" onClick={() => setMas([...mas, k])}>Ver los {xs.length - ver.length} que faltan</button>}</section> : null;
      })}
      {hechos.length > 0 && <details className="panel ck-g"><summary><h3>Hechos hoy <b className="cd-ok">{num(hechos.length)}</b></h3></summary><ul>{hechos.map((x) => (
        <li key={x.id} className="ck-h"><span><b>{x.nombre ?? "Sin nombre"}</b> · {dijo[x.hecho!.como]}{x.hecho!.nota && `: ${x.hecho!.nota}`}<small>{x.hecho!.proximo ? `Vuelve el ${fecha(x.hecho!.proximo)}` : "Sin próxima fecha"} · {x.closer}</small></span><button type="button" className="link" onClick={() => deshacer(x)}>Deshacer</button></li>))}</ul></details>}
      {(espera.a > 0 || espera.b > 0) && <p className="nota">Además: {num(espera.b)} con fecha más adelante, que aparecen solos ese día, y {num(espera.a)} P3 sin fecha que van entrando de a 10 por día.</p>}
      {todo && <Modal titulo="Actualizar lead" sub={<><b>{todo.nombre}</b> · {todo.closer}</>} onClose={() => setTodo(null)}><FormResultado oppId={todo.id} alGuardar={() => { setTodo(null); setAbierta(null); setTimeout(pedir, 1500); }} /></Modal>}
    </div>
  );
}

function Lead({ x, hoy, conCloser, tier, abierta, abrir, alMarcar, verTodo }: { x: Fila; hoy: string; conCloser: boolean; tier: string; abierta: boolean; abrir: () => void; alMarcar: (h: Fila["hecho"]) => void; verTodo: () => void }) {
  const u = ghlContacto(x.contact_id), w = wa(x.telefono), nivel = nivelDe(x.etapa), p = x.proximo?.slice(0, 10), atraso = p ? -diasHasta(p, hoy) : 0;
  const negocio = (x.negocio ?? "").replace(/\s*\(.*$/, ""), factura = (x.facturacion ?? "").replace(/\/Mes|USD/gi, "").replace(/\s+/g, " ").trim();
  const historia = [atraso > 0 ? `Atrasado ${atraso} ${atraso === 1 ? "día" : "días"}` : null, x.motivo, x.ultima_llamada ? `Llamada el ${fecha(diaDe(x.ultima_llamada))}` : "Nunca tuvo llamada", x.ultimo ? `${dijo[x.ultimo.como]} el ${fecha(x.ultimo.dia)}` : null].filter(Boolean);
  return (
    <li className={abierta ? "on" : ""}>
      <div className="ck-f">
        <button type="button" className="ck-t" aria-expanded={abierta} aria-label={`Marcar a ${x.nombre ?? "este lead"}`} onClick={abrir} />
        <div className="ck-q">
          <p>{u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre ?? "Sin nombre"}</a> : <b>{x.nombre ?? "Sin nombre"}</b>} <span className={`ck-n ${nivel}`}>{nivel}</span><ChipTier t={tier} />{conCloser && <span className="muted">{x.closer}</span>}</p>
          <p className="ck-i">{[factura, negocio, x.oferta].filter(Boolean).join(" · ")}</p>
          <p className="ck-i">{historia.join(" · ")}{x.sin_respuesta > 1 && <b className="cd-mal"> · {x.sin_respuesta} intentos sin respuesta</b>}</p>
          {x.ultimo?.nota && <p className="ck-i">«{x.ultimo.nota}»</p>}
          {x.resumen && <details className="ck-r"><summary>Qué se habló</summary><p>{x.resumen}</p></details>}
        </div>
        {w ? <a className="bt" href={w} target="_blank" rel="noreferrer">WhatsApp</a> : u ? <a className="bt" href={u} target="_blank" rel="noreferrer">Abrir en GHL</a> : <span />}
      </div>
      {abierta && <Tilde x={x} nivel={nivel} alMarcar={alMarcar} verTodo={verTodo} />}
    </li>
  );
}

function Tilde({ x, nivel, alMarcar, verTodo }: { x: Fila; nivel: string; alMarcar: (h: Fila["hecho"]) => void; verTodo: () => void }) {
  const [como, setComo] = useState<Como | null>(null);
  const [proximo, setProximo] = useState<string | null>(enDias(nivel === "P3" ? 7 : 1));
  const [nota, setNota] = useState("");
  const [nv, setNv] = useState(nivel);
  const [va, setVa] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!como) { setErr("Marca qué pasó."); return; }
    setVa(true); setErr(null);
    const { error } = await llamar("seguimientos", { accion: "hecho", id: x.id, como, proximo, nota, ...(nv !== nivel ? { nivel: nv } : {}) });
    setVa(false);
    if (error) setErr(error); else alMarcar({ como, nota: nota.trim() || null, proximo: nv === "P1" ? null : proximo });
  };
  return (
    <form className="rl ck-form" onSubmit={guardar}>
      <Pregunta t="¿Qué pasó?"><div className="rl-op tres">{COMO.map(([k, t]) => <button key={k} type="button" aria-pressed={como === k} onClick={() => { setComo(k); setErr(null); }}>{t}</button>)}</div></Pregunta>
      {nv !== "P1" && <Pregunta t="¿Cuándo lo vuelves a contactar?"><Cuando v={proximo} set={setProximo} desde={enDias(1)} /></Pregunta>}
      {/^P[135]$/.test(nivel) && <Pregunta t="Nivel"><div className="rl-op tres">{[["P5", "P5 · Caliente"], ["P3", "P3 · A futuro"], ["P1", "P1 · No interesado"]].map(([k, t]) => <button key={k} type="button" aria-pressed={nv === k} onClick={() => { setNv(k); if (k !== nv && k !== "P1") setProximo(enDias(k === "P3" ? 7 : 1)); }}>{t}</button>)}</div></Pregunta>}
      <label>Nota (opcional)<input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Qué dijo o qué falta" /></label>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="rl-pie"><button className="primary" disabled={va}>{va ? "Guardando…" : "Listo"}</button><button type="button" className="link" onClick={verTodo}>Compró, reservó u otro cambio</button></div>
    </form>
  );
}

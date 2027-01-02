// Seguimientos. 02-01-2027 (Agustín): P5, P3 y P1 son la lista de trabajo de cada closer, no etapas que se miran en el pipeline.
// Se filtra por closer, se agrega a alguien que no vino por agenda y se cambia nivel o fecha ahí mismo. Guarda en GHL (función seguimientos).
import { useEffect, useMemo, useState } from "react";
import { llamar } from "../../lib/fathom";
import { CLOSERS, ETAPAS_LISTA, seguimientos, verEtapa, topObjeciones, type DashDatos, type Filtros } from "../../lib/metricas";
import { ChecklistHoy } from "./ChecklistHoy";
import { Barras, C, ChipTier, Panel, Seg, Tabla, fecha, ghlContacto, num, pct } from "../ui";

const NIVEL: Record<string, string> = { "P5 - Compra este mes": "P5", "P3 - Interés pero no puede ahora": "P3", "P1 - No tiene interés en este momento": "P1" };
const ETAPA_DE: Record<string, string> = Object.fromEntries(Object.entries(NIVEL).map(([e, n]) => [n, e]));
const TXT: Record<string, string> = { P5: "P5 · Caliente", P3: "P3 · A futuro", P1: "P1 · No interesado" };
const ver = (e: string) => TXT[NIVEL[e]] ?? verEtapa(e);
const NIVELES = Object.keys(NIVEL), OTRAS = ETAPAS_LISTA.filter((e) => !NIVEL[e]);
const FIJAS = ["Reserva", "Cerrado - Contrato"]; // se cambian solo en GHL
const OTROS = "Otros"; // leads de quienes ya no toman llamadas o sin closer
interface Cambio { etapa?: string; proximo?: string | null }

/** Entra por el checklist del día; la lista completa queda al lado */
export function Seguimientos(p: { d: DashDatos; f: Filtros; setCloser: (c: string) => void }) {
  const [vista, setVista] = useState<"hoy" | "todos">("hoy");
  const filtra = p.f.tier !== "Todos" || p.f.fuente !== "Todas"; // el checklist respeta los mismos filtros de tier y fuente
  const ids = useMemo(() => (filtra ? new Set(seguimientos(p.d, { ...p.f, closer: "Todos" }).map((x) => x.id)) : null), [p.d, p.f, filtra]);
  return (
    <div className="tab-col">
      <Seg label="Vista de seguimientos" value={vista} onChange={setVista} options={[["hoy", "Checklist de hoy"], ["todos", "Todos los leads"]] as const} />
      {vista === "hoy" ? <ChecklistHoy closer={p.f.closer} ids={ids} setCloser={p.setCloser} /> : <Lista {...p} />}
    </div>
  );
}

function Lista({ d, f, setCloser }: { d: DashDatos; f: Filtros; setCloser: (c: string) => void }) {
  const [etapa, setEtapa] = useState<string>("Todos");
  const [cambios, setCambios] = useState<Record<string, Cambio>>({});
  const [agregar, setAgregar] = useState(false);
  const [aviso, setAviso] = useState<{ error?: boolean; t: string } | null>(null);
  // Lo recién guardado se ve al instante; la base lo confirma en el minuto siguiente
  const dd = useMemo(() => ({ ...d, opps: d.opps.map((o) => { const c = cambios[o.id]; return c ? { ...o, etapa: c.etapa ?? o.etapa, proximo_seguimiento: c.proximo === undefined ? o.proximo_seguimiento : c.proximo } : o; }) }), [d, cambios]);
  const editar = async (id: string, c: { nivel?: string; proximo?: string }) => {
    const antes = cambios[id];
    setAviso(null);
    setCambios((x) => ({ ...x, [id]: { ...x[id], ...(c.nivel ? { etapa: ETAPA_DE[c.nivel] } : {}), ...(c.proximo !== undefined ? { proximo: c.proximo || null } : {})} }));
    const { error } = await llamar("seguimientos", { accion: "editar", id, ...c });
    if (error) { setAviso({ error: true, t: error }); setCambios((x) => { const y = { ...x }; if (antes) y[id] = antes; else delete y[id]; return y; }); }
  };
  const todas = useMemo(() => seguimientos(dd, f), [dd, f]);
  const sinCloser = useMemo(() => seguimientos(dd, { ...f, closer: "Todos" }), [dd, f]);
  const filas = etapa === "Todos" ? todas : todas.filter((x) => x.etapa === etapa);
  const obj = useMemo(() => topObjeciones(d, new Set(filas.map((x) => x.persona))), [d, filas]);
  const grupo = (c: string | null) => (c && CLOSERS.includes(c) ? c : OTROS);
  const closersM = [...CLOSERS, OTROS].filter((c) => sinCloser.some((x) => grupo(x.closer) === c));
  const cuenta = (c: string | null, e: string | null) => sinCloser.filter((x) => (c == null || grupo(x.closer) === c) && (e == null || x.etapa === e)).length;

  return (
    <div className="tab-col">
      <div className="sg-barra"><Seg label="Nivel" value={etapa} onChange={setEtapa}
        options={[["Todos", `Todos · ${todas.length}`], ...NIVELES.map((e) => [e, `${ver(e)} · ${todas.filter((x) => x.etapa === e).length}`] as const)] as const} />
        <select className={`fl ${OTRAS.includes(etapa) ? "on" : ""}`} aria-label="Otra etapa" value={OTRAS.includes(etapa) ? etapa : ""} onChange={(e) => setEtapa(e.target.value)}><option value="" disabled hidden>Otra etapa</option>{OTRAS.map((e) => <option key={e} value={e}>{`${ver(e)} · ${todas.filter((x) => x.etapa === e).length}`}</option>)}</select>
        <button className="primary" onClick={() => setAgregar(true)}>Agregar lead</button></div>
      {aviso && <p className={aviso.error ? "error" : "cd-ok"} role="status">{aviso.t}</p>}
      <div className="fila-70-30">
        <Panel className="lleno" titulo={`${etapa === "Todos" ? "Todas las oportunidades" : ver(etapa)} · ${filas.length}`} extra={<span className="muted">Cambia el nivel o la fecha aquí y queda en GHL. Primero, vencidos y sin fecha</span>}>
          <Tabla
            rows={filas}
            porPagina={12}
            buscar={(x) => `${x.nombre ?? ""} ${x.telefono ?? ""}`}
            rowCls={(x) => (x.estado === "vencido" || x.estado === "sin fecha" ? "fila-roja" : x.estado === "hoy" ? "fila-ambar" : "")}
            cols={[
              { k: "n", label: "Lead", align: "l", get: (x) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre ?? "—"}</a> : x.nombre ?? "—"; } },
              { k: "t", label: "Teléfono", get: (x) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer">{x.telefono ?? "—"}</a> : x.telefono ?? "—"; } },
              { k: "c", label: "Closer", get: (x) => x.closer ?? "—" },
              { k: "ti", label: "Tier", get: (x) => <ChipTier t={x.tier} /> },
              { k: "e", label: "Nivel", get: (x) => (x.abierta && !FIJAS.includes(x.etapa)
                ? <select className="sg-campo" aria-label={`Nivel de ${x.nombre ?? "lead"}`} value={NIVEL[x.etapa] ?? ""} onChange={(e) => editar(x.id, { nivel: e.target.value })}>{!NIVEL[x.etapa] && <option value="" disabled>{ver(x.etapa)}</option>}{Object.keys(TXT).map((n) => <option key={n} value={n}>{TXT[n]}</option>)}</select>
                : x.abierta || x.etapa === "Cerrado - Contrato" ? ver(x.etapa) : `${ver(x.etapa)} (perdida)`) },
              { k: "m", label: "Motivo", align: "l", get: (x) => <span className="recorte" title={x.motivo ?? ""}>{x.motivo ?? "—"}</span> },
              { k: "f", label: "Llamada", get: (x) => fecha(x.fecha_llamada) },
              { k: "pr", label: "Próximo seguimiento", get: (x) => !x.abierta ? fecha(x.proximo) : <Fecha key={`${x.id}${x.proximo}`} valor={x.proximo} nombre={x.nombre} guardar={(v) => editar(x.id, { proximo: v })} />, cls: (x) => `estado-${x.estado.replace(" ", "-")}` },
              { k: "d", label: "Días en etapa", get: (x) => num(x.dias_en_etapa) },
            ]}
            vacio="Sin oportunidades con estos filtros"
          />
        </Panel>
        <div className="tab-col">
          <Panel titulo="Closer × nivel">
            <div className="tabla-scroll">
              <table className="t2 matriz">
                <thead><tr><th className="l">Closer</th>{NIVELES.map((e) => <th key={e}>{NIVEL[e]}</th>)}<th>Otras</th><th>Total</th></tr></thead>
                <tbody>
                  {closersM.map((c) => (
                    <tr key={c}>
                      <td className="l">{c}</td>
                      {NIVELES.map((e) => <td key={e}>{c === OTROS ? cuenta(c, e) || "·" : <button className="link" onClick={() => { setCloser(c); setEtapa(e); }}>{cuenta(c, e) || "·"}</button>}</td>)}
                      <td>{cuenta(c, null) - NIVELES.reduce((t, e) => t + cuenta(c, e), 0) || "·"}</td>
                      <td>{c === OTROS ? <b>{cuenta(c, null)}</b> : <button className="link" onClick={() => { setCloser(c); setEtapa("Todos"); }}><b>{cuenta(c, null)}</b></button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel className="lleno" titulo="Top 5 objeciones" fuente="GHL">
            <div className="grafico">
              <Barras horizontal data={obj.top.map((o) => ({ k: o.objecion, v: o.pct }))} x="k" series={[{ key: "v", label: "% de leads", color: C.neutro }]} fmt={pct} />
            </div>
            <p className="nota">{obj.total} leads de la tabla con motivo cargado en GHL (Motivo de pérdida · Motivo de no venta · Razón de seguimiento).</p>
          </Panel>
        </div>
      </div>
      {agregar && <Agregar fijo={d.closer_fijo} sugerido={f.closer} onClose={() => setAgregar(false)} onListo={(t) => { setAgregar(false); setAviso({ t }); }} />}
    </div>
  );
}

// Guarda al salir del campo, no con cada tecla
function Fecha({ valor, nombre, guardar }: { valor: string | null; nombre: string | null; guardar: (v: string) => void }) {
  const [v, setV] = useState(valor?.slice(0, 10) ?? "");
  const listo = () => { if (v !== (valor?.slice(0, 10) ?? "")) guardar(v); };
  return <input className="sg-campo" type="date" aria-label={`Próximo seguimiento de ${nombre ?? "lead"}`} value={v} onChange={(e) => setV(e.target.value)} onBlur={listo} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

function Agregar({ fijo, sugerido, onClose, onListo }: { fijo: string | null; sugerido: string; onClose: () => void; onListo: (t: string) => void }) {
  const [x, setX] = useState({ nombre: "", telefono: "", email: "", nivel: "P5", closer: fijo ?? (CLOSERS.includes(sugerido) ? sugerido : ""), proximo: "", nota: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const campo = (k: keyof typeof x) => ({ value: x[k], onChange: (e: { target: { value: string } }) => setX({ ...x, [k]: e.target.value }) });
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const { data, error } = await llamar<{ existia: boolean }>("seguimientos", { accion: "crear", ...x });
    setBusy(false);
    if (error) { setErr(error); return; }
    onListo(data?.existia ? `${x.nombre} ya estaba en GHL: quedó en ${x.nivel}. Se actualiza aquí en un minuto.` : `${x.nombre} quedó en GHL como ${x.nivel}. Aparece aquí en un minuto.`);
  };
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer cp" role="dialog" aria-label="Agregar lead">
        <header><h2>Agregar lead</h2><button className="link" onClick={onClose}>Cerrar</button></header>
        <form className="sg-form" onSubmit={enviar}>
          <label>Nombre<input {...campo("nombre")} required autoFocus /></label>
          <label>Teléfono, con código de país<input type="tel" placeholder="+1 305 555 0100" {...campo("telefono")} required /></label>
          <label>Nivel<select {...campo("nivel")}>{Object.keys(TXT).map((n) => <option key={n} value={n}>{TXT[n]}</option>)}</select></label>
          {!fijo && <label>Closer<select {...campo("closer")} required><option value="" disabled>Elegir</option>{CLOSERS.map((c) => <option key={c}>{c}</option>)}</select></label>}
          <label>Próximo seguimiento<input type="date" {...campo("proximo")} /></label>
          <label>Email (opcional)<input type="email" {...campo("email")} /></label>
          <label>Nota (opcional)<textarea rows={3} {...campo("nota")} /></label>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar en GHL"}</button>
        </form>
      </div>
    </div>
  );
}

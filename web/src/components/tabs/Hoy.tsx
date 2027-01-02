// 30-12-2026 (Agustín: «completamente nueva, para verlo rápido y saber qué accionar»).
// «Uno por uno»: el color de la portada dice si vamos bien, abajo van las tareas con su mensaje listo, y al final cada lead es una ficha.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { rpcReintento, type ReportRow } from "../../lib/supabase";
import { ETAPA_CORTA, esNicho, hoyISO, type DashDatos, type Filtros } from "../../lib/metricas";
import { CALIFICADAS, PLAN, TASAS, TIERS, agendasAds, embudo, fichas, gastoDe, metaDe, parteDelMes, personas, proximas, type DatosOferta, type Ficha, type Salida } from "../../lib/oferta";
import { Seg, fecha, ghlContacto, money, num, pct } from "../ui";

interface Seguir { contact_id: string; nombre: string; grupo: string; closer: string; ultima: string | null; dias: number | null; proxima: string | null; objecion: string | null }
interface Pend { id: string; contact_id: string; nombre: string; closer: string; inicio: string; falta: string }
interface Quien { id: string; nombre: string; tier: string; closer: string; nota?: string; href: string | null }
interface Tarea { k: string; n: number; titulo: string; porque: string; quienes: Quien[]; pedido: string; grande?: boolean }
const PESO: Record<string, number> = { T1: 0, T2: 1, T3: 2, T4: 3 };
const porTier = (a: { tier: string }, b: { tier: string }) => (PESO[a.tier] ?? 4) - (PESO[b.tier] ?? 4);
const MES = (ym: string) => { const s = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleString("es", { month: "long" }); return s[0].toUpperCase() + s.slice(1); };
const haceDias = (n: number) => { const x = new Date(`${hoyISO()}T12:00:00`); x.setDate(x.getDate() - n); return x.toISOString().slice(0, 10); };
const plural = (n: number, uno: string, mas: string) => (n === 1 ? uno : mas);

// ───────── Portada ─────────
function Portada({ d, o, f, from, to }: { d: DashDatos; o: DatosOferta | null; f: Filtros; from: string; to: string }) {
  const e = useMemo(() => embudo(d, f, from, to), [d, f, from, to]);
  const entero = f.tier === "Todos" && f.closer === "Todos" && f.fuente === "Todas";
  const m = entero ? metaDe(o, from, to) : null, hoy = hoyISO(), ym = from.slice(0, 7);
  const dia = !m || hoy < from ? 0 : +(to < hoy ? to : hoy).slice(8), parte = m ? parteDelMes(ym, dia) : 0;
  const conAds = f.closer === "Todos" && ["Todas", "Ads"].includes(f.fuente), todas = f.tier === "Todos", nichoT = f.tier === "Nicho", deQue = todas ? "calificadas" : nichoT ? "del nicho" : `de ${f.tier}`;
  const n = e.total.cierres_totales, toca = m ? Math.floor(m.clientes * parte) : 0, cierra = m && parte ? Math.round(n / parte) : 0;
  const ag = conAds ? agendasAds(o, from, to, todas ? CALIFICADAS : nichoT ? undefined : [f.tier]) : null, agNicho = todas && ag ? agendasAds(o, from, to) ?? 0 : null, gasto = conAds ? gastoDe(o, from, to) : null, costo = ag && gasto ? gasto / ag : null, tope = m?.costo_agenda ?? 120;
  const agToca = m ? Math.floor(m.agendas * parte) : 0, flojas = !!m && ag != null && agToca >= 5 && ag < agToca * 0.85, caro = costo != null && costo > tope * 1.15;
  const sig = o?.metas.filter((x) => x.mes.slice(0, 7) > ym).sort((a, b) => a.mes.localeCompare(b.mes))[0];
  const estado = !m ? "cerrado" : toca < 1 && n === 0 ? "arranque" : n < toca ? "mal" : flojas || caro ? "ojo" : "bien";
  const mesEntero = from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7), nombre = mesEntero ? MES(ym) : from !== to ? "En el período" : from === hoy ? "Hoy" : from === haceDias(1) ? "Ayer" : "Ese día";
  const titulo = estado === "mal" ? <>Vamos atrasados: {plural(toca - n, "falta", "faltan")} {toca - n} {plural(toca - n, "cliente", "clientes")}</>
    : estado === "bien" ? <>Vamos bien: {n} {plural(n, "cliente", "clientes")}, tocaban {toca}</>
    : estado === "ojo" ? <>Clientes al día, pero {flojas ? "faltan agendas" : "la agenda sale cara"}</>
    : estado === "arranque" ? <>{nombre} arranca: {m!.clientes} clientes por ganar</>
    : <>{nombre}{mesEntero ? (ym < hoy.slice(0, 7) ? " cerró con " : " va con ") : ": "}{n} {plural(n, "cliente", "clientes")}</>;
  const bajada = m && estado !== "arranque" ? `Hoy tocan ${toca} de ${m.clientes}. A este ritmo el mes cierra con ${cierra}.` : m ? "La primera meta del plan cae en unos días. Lo que mueve el número hoy es llenar la agenda." : !entero ? `Solo ${[f.closer !== "Todos" && f.closer, f.tier !== "Todos" && f.tier, f.fuente !== "Todas" && f.fuente].filter(Boolean).join(", ")}. ${money(e.total.vendido)} vendidos.` : sig && mesEntero ? `${MES(sig.mes)} pide ${sig.clientes}.` : `${money(e.total.vendido)} vendidos.`;
  const huecos = m?.clientes ?? (mesEntero && entero && sig ? sig.clientes : n), marca = m ? toca : null;
  const Pista = ({ l, v, de, debia, s }: { l: string; v: string; de?: number; debia?: number; s: ReactNode }) => (
    <div className="hp"><span>{l}</span><strong>{v}</strong>{de != null && <i className="hp-b"><b style={{ width: `${Math.min(100, de * 100)}%` }} />{debia != null && <u style={{ left: `${Math.min(100, debia * 100)}%` }} />}</i>}<small>{s}</small></div>
  );
  return (
    <section className={`portada e-${estado}`}>
      <div className="po-txt"><h1>{titulo}</h1><p>{bajada}</p></div>
      <div className="po-huecos" role="img" aria-label={`${n} clientes de ${huecos}${marca != null ? `; a hoy tocan ${marca}` : ""}`}>
        {Array.from({ length: Math.max(huecos, n) }, (_, i) => <i key={i} className={i < n ? "si" : marca != null && i < marca ? "debe" : ""} />)}
      </div>
      <div className="po-pistas">
        {ag != null && <Pista l={`Agendas ${deQue}`} v={num(ag)} de={m ? ag / m.agendas : undefined} debia={m ? parte : undefined} s={m ? (ag >= agToca ? `Al día. Meta ${num(m.agendas)}` : `Faltan ${num(agToca - ag)} para ir al día. Meta ${num(m.agendas)}`) + (agNicho != null ? `. ${num(agNicho)} del nicho` : "") : agNicho != null ? `De anuncios. ${num(agNicho)} del nicho` : "De anuncios"} />}
        {ag != null && <Pista l={`Cada agenda ${todas ? "calificada" : deQue} cuesta`} v={money(costo)} s={!todas && !nichoT ? "Todo el gasto entre estas agendas" : costo == null ? `Tope ${money(tope)}` : costo > tope ? `${money(costo - tope)} sobre el tope de ${money(tope)}` : `Dentro del tope de ${money(tope)}`} />}
        {gasto != null && <Pista l="Invertido en anuncios" v={money(gasto)} de={m ? gasto / m.inversion : undefined} debia={m ? parte : undefined} s={m ? `Hoy tocan ${money(m.inversion * parte)} de ${money(m.inversion)}` : "En el período"} />}
        <Pista l="Cobrado" v={money(e.total.cobrado_total)} s={`${money(e.total.vendido)} vendidos`} />
      </div>
    </section>
  );
}

// ───────── Tareas ─────────
function Copiar({ texto, children, fuerte }: { texto: () => string; children: ReactNode; fuerte?: boolean }) {
  const [st, setSt] = useState<"" | "ok" | "no">("");
  return <button type="button" className={fuerte ? "bt fuerte" : "bt"} onClick={() => navigator.clipboard.writeText(texto()).then(() => setSt("ok"), () => setSt("no")).finally(() => setTimeout(() => setSt(""), 2200))}>{st === "ok" ? "Copiado" : st === "no" ? "No se pudo copiar" : children}</button>;
}
const mensaje = (t: Tarea) => {
  const cs = [...new Set(t.quienes.map((x) => x.closer))].sort();
  return [`*${t.pedido}*`, ...cs.flatMap((c) => ["", ...(c ? [`*${c}*`] : []), ...t.quienes.filter((x) => x.closer === c).map((x, i) => `${i + 1}. ${x.nombre}${TIERS[x.tier] && esNicho(x.tier) ? ` (${x.tier})` : ""}${x.nota ? `, ${x.nota}` : ""}`)])].join("\n");
};
const Persona = ({ x }: { x: Quien }) => { const c = <><em className={`tt ${x.tier}`}>{x.tier === "Sin dato" ? "?" : x.tier}</em><span>{x.nombre}</span><small>{[x.closer, x.nota].filter(Boolean).join(", ")}</small></>; return x.href ? <a className="quien" href={x.href} target="_blank" rel="noreferrer">{c}</a> : <span className="quien">{c}</span>; };

function UnaTarea({ t, i }: { t: Tarea; i: number }) {
  const [todo, setTodo] = useState(false);
  const ver = todo ? t.quienes : t.quienes.slice(0, 4), resto = t.quienes.length - ver.length;
  const cs = [...new Set(t.quienes.map((x) => x.closer).filter(Boolean))].map((c) => `${c}\u00a0${t.quienes.filter((x) => x.closer === c).length}`);
  return (
    <li className={`tarea ${i === 0 ? "uno" : ""}`}>
      <div className="ta-n">{num(t.n)}</div>
      <div className="ta-c">
        <h3>{t.titulo}</h3><p>{t.porque}</p>
        <div className="ta-q">{ver.map((x) => <Persona key={x.id} x={x} />)}</div>
        {(i > 3 || t.quienes.length > 4) && <button type="button" className="mas" aria-expanded={todo} onClick={() => setTodo(!todo)}>{todo ? "Ver menos" : i > 3 ? "Ver quiénes son" : `Ver ${resto} más`}</button>}
      </div>
      <div className="ta-b"><Copiar fuerte={i === 0} texto={() => mensaje(t)}>Copiar mensaje</Copiar>{cs.length > 0 && <small>{cs.join(" · ")}</small>}</div>
    </li>
  );
}

function useTareas(d: DashDatos, o: DatosOferta | null, f: Filtros, from: string, to: string, reloadKey: number) {
  const [seg, setSeg] = useState<Seguir[]>([]);
  const [pend, setPend] = useState<Pend[]>([]);
  const [ads, setAds] = useState<{ nombre: string; id: string; gasto: number }[]>([]);
  const [listo, setListo] = useState(false);
  useEffect(() => {
    let vivo = true;
    const hoy = hoyISO();
    Promise.all([
      rpcReintento<{ filas: Seguir[] }>("com_seguimientos", {}), rpcReintento<{ pendientes: Pend[] }>("control_diario", { p_dia: hoy }),
      rpcReintento<ReportRow[]>("report", { p_from: from, p_to: to, p_level: "ad" }), rpcReintento<{ entity_id: string; t1: number; t2: number; t3: number }[]>("report_tiers", { p_from: from, p_to: to, p_level: "ad" }),
    ]).then(([s, c, r, t]) => {
      if (!vivo) return;
      setSeg(s.data?.filas ?? []); setPend(c.data?.pendientes ?? []);
      const nicho = new Map((t.data ?? []).map((x) => [x.entity_id, Number(x.t1) + Number(x.t2) + Number(x.t3)]));
      setAds((r.data ?? []).filter((x) => x.status === "ACTIVE" && !nicho.get(x.entity_id)).map((x) => ({ id: x.entity_id, nombre: x.entity_name, gasto: Number(x.spend) })));
      setListo(true);
    });
    return () => { vivo = false; };
  }, [from, to, reloadKey]);

  const tareas = useMemo(() => {
    const T = new Map((o?.tiers ?? []).map((x) => [x[0], x[2]])), tier = (id: string | null) => T.get(id ?? "") ?? "Sin dato";
    const ok = (x: { closer: string; tier: string }) => (f.closer === "Todos" || x.closer === f.closer) && (f.tier === "Todos" || (f.tier === "Nicho" ? esNicho(x.tier) : x.tier === f.tier));
    const q = (x: { contact_id: string | null; nombre: string; closer: string }, id: string, nota?: string): Quien => ({ id, nombre: x.nombre, closer: x.closer, tier: tier(x.contact_id), nota, href: ghlContacto(x.contact_id) });
    // Closer sin ninguna llamada en 21 días: sus leads no los está trabajando nadie
    const corte = haceDias(21), activos = new Set(d.llamadas.filter((l) => l.fecha >= corte).map((l) => l.closer));
    const nota = (x: Seguir) => (x.ultima ? `habló el ${fecha(x.ultima)}` : "sin llamada registrada");
    const abiertos = seg.filter((x) => !x.proxima || x.proxima < hoyISO());
    const p5 = abiertos.filter((x) => x.grupo === "p5" && activos.has(x.closer)).map((x) => q(x, `p${x.contact_id}`, nota(x))).filter(ok).sort(porTier);
    const solos = abiertos.filter((x) => ["p5", "segunda"].includes(x.grupo) && !activos.has(x.closer)).map((x) => q(x, `h${x.contact_id}`, x.grupo === "p5" ? "seguimiento caliente" : "espera segunda llamada")).filter(ok).sort(porTier);
    const segunda = abiertos.filter((x) => x.grupo === "segunda" && activos.has(x.closer)).map((x) => q(x, `s${x.contact_id}`, nota(x))).filter((x) => ok(x) && ["T1", "T2"].includes(x.tier)).sort(porTier);
    const vistos = new Set([...p5, ...solos, ...segunda].map((x) => x.id.slice(1)));
    const mes = personas(d, o, f, haceDias(30), hoyISO()).filter((x) => esNicho(x.tier) && !x.oferta && !x.compro && x.abierta);
    const sin = mes.filter((x) => !x.soloHoja && !vistos.has(x.contact_id ?? "")).map((x) => q(x, `o${x.persona}`, `vino el ${fecha(x.dia)}`)).sort(porTier);
    const duda = mes.filter((x) => x.soloHoja).map((x) => q(x, `d${x.persona}`, `vino el ${fecha(x.dia)}`)).sort(porTier);
    const res = pend.filter((x) => x.falta === "Resultado").map((x) => q(x, `r${x.id}`, `cita del ${fecha(x.inicio.slice(0, 10))}`)).filter(ok).sort(porTier);
    const tope = (metaDe(o, from, to)?.costo_agenda ?? 120) * 2, caros = f.closer === "Todos" ? ads.filter((x) => x.gasto >= tope).sort((a, b) => b.gasto - a.gasto) : [];
    const n = (k: string, xs: Quien[], titulo: string, porque: string, pedido: string): Tarea => ({ k, n: xs.length, titulo, porque, quienes: xs, pedido });
    return [
      n("p5", p5, "Ciérralos: están en seguimiento caliente", "Ninguno tiene próxima llamada puesta. Es la venta más cerca que hay.", "Están en seguimiento caliente. Llámalos hoy y deja la próxima fecha en GHL"),
      n("solos", solos, "Reasígnalos: su closer ya no toma llamadas", "Quedaron a mitad de camino y su closer no tuvo ninguna llamada en 21 días.", "Reasignar estos leads: su closer ya no toma llamadas"),
      n("sin", sin, "Vuelve a llamarlos: vinieron y no oyeron la oferta", "Son del nicho, estuvieron en la llamada y se fueron sin precio.", "Vinieron a la llamada y no recibieron la oferta. Vuelve a llamarlos y preséntala"),
      n("segunda", segunda, "Ponles fecha a la segunda llamada", "Son T1 y T2, los que más facturan, y no tienen día puesto.", "Falta la fecha de la segunda llamada. Agéndala en los próximos 7 días"),
      n("res", res, "Carguen si vino o no", "Sin ese dato la asistencia es aproximada.", "Falta cargar el resultado de estas llamadas en GHL"),
      n("duda", duda, "Confirmen si hubo oferta", "La planilla dice que sí y GHL dice que no.", "Confirma en GHL si le hiciste la oferta"),
      { ...n("ads", caros.map((x) => ({ id: x.id, nombre: x.nombre, tier: "", closer: "", nota: `${money(x.gasto)} gastados`, href: null })), "Revisen estos anuncios activos", `Gastaron ${money(tope)} o más sin traer una sola agenda del nicho.`, "Revisar estos anuncios: no trajeron agendas del nicho") },
    ].filter((t) => t.n > 0);
  }, [seg, pend, ads, d, o, f, from, to]);
  return { tareas, listo };
}

// ───────── Tablero: cada lead es una ficha ─────────
const COLS: [Salida, string][] = [["novino", "No vino"], ["sinoferta", "Vino, sin oferta"], ["nocompro", "Con oferta, no compró"], ["cliente", "Cliente"]];
function Tablero({ d, o, f, from, to }: { d: DashDatos; o: DatosOferta | null; f: Filtros; from: string; to: string }) {
  const [quien, setQuien] = useState<"nicho" | "todos">("nicho");
  const [sel, setSel] = useState<Ficha | null>(null);
  const todas = useMemo(() => fichas(d, o, f, from, to), [d, o, f, from, to]);
  const xs = quien === "nicho" && f.tier === "Todos" ? todas.filter((x) => esNicho(x.tier)) : todas, m = metaDe(o, from, to) ?? TASAS;
  const c = (s: Salida) => xs.filter((x) => x.salida === s).length, vino = xs.length - c("novino"), of = c("nocompro") + c("cliente"), cc = m.cierre / m.oferta;
  // Paso con el desvío más firme contra la meta (mínimo 5 casos y que no sea casualidad)
  const pasos = [{ s: "novino", a: vino, b: xs.length, meta: m.asistencia, t: "vino" }, { s: "sinoferta", a: of, b: vino, meta: m.oferta, t: "recibió la oferta" }, { s: "nocompro", a: c("cliente"), b: of, meta: cc, t: "compró" }]
    .map((p) => ({ ...p, z: p.b >= 5 ? (p.a - p.b * p.meta) / Math.sqrt(p.b * p.meta * (1 - p.meta)) : 0 }));
  const peor = [...pasos].sort((a, b) => a.z - b.z)[0], fuga = peor && peor.z <= -1.64 ? peor.s : null;
  const closers = [...new Set(xs.map((x) => x.closer))].map((k) => ({ k, n: xs.filter((x) => x.closer === k).length })).sort((a, b) => b.n - a.n);
  if (!todas.length) return null;
  return (
    <section className="tablero">
      <header><h2>Lead por lead</h2>{f.tier === "Todos" && <Seg label="Qué leads" value={quien} onChange={(v) => { setQuien(v); setSel(null); }} options={[["nicho", "Nicho"], ["todos", "Todos"]] as const} />}</header>
      <div className="tb">
        <div className="tb-f tb-h"><span />{COLS.map(([s, l]) => { const p = pasos.find((x) => x.s === s); return <div key={s} className={`tb-c s-${s} ${fuga === s ? "fuga" : ""}`}><strong>{c(s)}</strong><span>{l}</span>{p && p.b > 0 && <small>{pct(p.a / p.b)} {p.t}, meta {pct(p.meta)}</small>}{fuga === s && <b>Aquí se pierde más</b>}</div>; })}</div>
        {closers.map(({ k, n }) => (
          <div className="tb-f" key={k}><span className="tb-k"><b>{k}</b><small>{n}</small></span>
            {COLS.map(([s]) => <div key={s} className={`tb-c s-${s}`}>{xs.filter((x) => x.closer === k && x.salida === s).sort(porTier).map((x) => <button type="button" key={x.persona} className={`fi ${x.tier.replace(" ", "")} ${x.duda ? "duda" : ""} ${sel?.persona === x.persona ? "on" : ""}`} title={`${x.nombre} · ${x.tier}`} aria-label={`${x.nombre}, ${x.tier}`} onClick={() => setSel(sel?.persona === x.persona ? null : x)}>{esNicho(x.tier) ? x.tier[1] : ""}</button>)}</div>)}
          </div>
        ))}
      </div>
      {sel ? <div className="tb-d" role="status"><div><h3>{sel.nombre}</h3><p>{[TIERS[sel.tier]?.quien, sel.closer, `${sel.salida === "novino" ? "cita" : "vino"} el ${fecha(sel.dia)}`].join(" · ")}</p><p>{sel.salida === "cliente" ? "Compró." : sel.duda ? "La planilla dice que recibió la oferta y GHL dice que no." : sel.motivo ? `Motivo: ${sel.motivo}.` : "Sin motivo cargado."}{sel.etapa && sel.salida !== "cliente" ? ` Hoy está en ${ETAPA_CORTA[sel.etapa] ?? sel.etapa}.` : ""}</p></div>{ghlContacto(sel.contact_id) && <a className="bt fuerte" href={ghlContacto(sel.contact_id)!} target="_blank" rel="noreferrer">Abrir en GHL</a>}</div>
        : <p className="tb-l">Toca una ficha para ver quién es. El número es el tier: 1 factura US$50.000 o más, 2 entre 20.000 y 50.000, 3 hasta 20.000. Con borde punteado, oferta por confirmar.</p>}
    </section>
  );
}

export function Hoy({ d, o, f, from, to, reloadKey, actualizar, actualizando, foto, irANumeros }: { d: DashDatos; o: DatosOferta | null; f: Filtros; from: string; to: string; reloadKey: number; actualizar: () => void; actualizando: boolean; foto: string | null; irANumeros: () => void }) {
  const { tareas, listo } = useTareas(d, o, f, from, to, reloadKey);
  const prox = useMemo(() => proximas(d, f), [d, f]);
  // Meta y la foto comercial solo se renuevan con el botón Actualizar: si el período llega hasta hoy y alguna es vieja, se avisa arriba
  const horas = (x?: string | null) => (x ? Math.floor((Date.now() - +new Date(x)) / 36e5) : 0);
  const hMeta = o?.gasto ? horas(d.sync?.meta) : 0, hGhl = horas(foto), viejo = to >= haceDias(0) ? Math.max(hMeta, hGhl) : 0;
  const hora = (x: string) => new Date(x).toLocaleString("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="hoy">
      {viejo >= 3 && <p className="viejo"><span>{hGhl >= 3 && hMeta >= 3 ? "Los datos son" : hGhl >= 3 ? "Los datos de llamadas y ventas son" : "El gasto de anuncios es"} de hace {viejo < 48 ? `${viejo} horas` : `${Math.floor(viejo / 24)} días`}.</span><button type="button" className="bt" onClick={actualizar} disabled={actualizando}>{actualizando ? "Actualizando…" : "Actualizar"}</button></p>}
      <Portada d={d} o={o} f={f} from={from} to={to} />
      <div className="hoy-2">
        <section className="tareas">
          <h2>Haz esto ahora</h2>
          {!listo ? <p className="tb-l">Buscando qué falta…</p> : !tareas.length ? <p className="tb-l">No queda nada pendiente.</p> : <ol>{tareas.slice(0, 3).map((t, i) => <UnaTarea key={t.k} t={t} i={i} />)}</ol>}
          {tareas.length > 3 && <><h2 className="luego">Después</h2><ol className="chicas">{tareas.slice(3).map((t) => <UnaTarea key={t.k} t={t} i={9} />)}</ol></>}
        </section>
        <section className="proximas">
          <h2>Próximas llamadas</h2>
          {prox.length ? <ul>{prox.slice(0, 8).map((x) => { const p = TIERS[x.tier]?.plan, u = ghlContacto(x.contact_id); return <li key={x.id}><time>{hora(x.inicio)}</time><div>{u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre}</a> : <b>{x.nombre}</b>}<small>{x.closer} · {x.tier}</small></div><strong>{p ? PLAN[p] : "Otro rubro"}</strong></li>; })}</ul> : <p className="tb-l">No hay llamadas agendadas.</p>}
          {prox.length > 0 && <p className="tb-l">A la derecha, el plan que le toca a cada uno.</p>}
        </section>
      </div>
      <Tablero d={d} o={o} f={f} from={from} to={to} />
      <button type="button" className="bt al-numeros" onClick={irANumeros}>Ver todos los números</button>
    </div>
  );
}

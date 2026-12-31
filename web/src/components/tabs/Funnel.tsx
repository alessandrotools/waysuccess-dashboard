// 31-12-2026 (Agustín): la parte de Funnel. Cuánta gente entra a la página, cuánta ve el VSL y cuánta agenda. Solo tráfico de anuncios.
// Datos: dash_funnel (landing_eventos, uno por persona, desde el 30-12). Antes de esa fecha, clics y visitas de Meta.
import { useEffect, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { rpcReintento } from "../../lib/supabase";
import { Panel, Tabla, dec, fecha, money, num, pct } from "../ui";

interface Totales { gasto: number; clics: number; lpv: number; agendas: number; calificadas: number; nicho: number; nicho_paso: number; nicho_asistio: number; nicho_compro: number; asistio: number; compro: number; visitas?: number; play?: number; mitad?: number; calendario?: number }
interface Pagina { lp: "larga" | "vsl"; visitas: number; play: number; mitad: number; boton: number; calendario: number; agendas: number; calificadas: number; nicho: number; paso: number; asistio: number; compro: number }
interface Campana { id: string; nombre: string; gasto: number; clics: number; visitas: number; play: number | null; mitad: number | null; calendario: number | null; agendas: number; nicho: number }
interface Vsl { desde: string | null; personas: number; duracion: number | null; mediana: number | null; terminaron: number; puntos: { t: number; n: number; larga: number; vsl: number }[] | null }
interface Datos {
  vsl?: Vsl | null;
  inicio: string; desde: string; hasta: string; propio: boolean; total: Totales; campanas: Campana[] | null; ab: Pagina[] | null;
  video: { lp: "larga" | "vsl"; play: boolean; personas: number; mitad: number; agendaron: number }[] | null;
  equipo: { movil: boolean; visitas: number }[] | null;
  semanas: { sem: string; visitas: number; gasto: number; agendas: number }[] | null;
}

const NOMBRE = { larga: "Página larga", vsl: "Página de solo VSL" } as const;
const r = (a: number, b: number) => (b > 0 ? a / b : null);
const sumar = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return `${x.getDate()}/${x.getMonth() + 1}`; };
// «VSL | REED-2 OD4 limpio | DFY | FRÍO Adv+ USA | CBO | 15-12» → «REED-2 OD4 limpio · 15-12». El nombre entero queda al pasar el mouse.
const corto = (n: string) => n.split(/\s*\|\s*/).filter((x) => !/^(VSL|DFY|CBO.{0,5}|FR[IÍ]O.*|Calls|\d)$/i.test(x)).join(" · ") || n;
const Frac = ({ a, b }: { a: number; b: number }) => (b ? <><b>{pct(r(a, b))}</b> <span className="muted">{num(a)} de {num(b)}</span></> : <span className="muted">—</span>);

export function Funnel({ from, to, reloadKey }: { from: string; to: string; reloadKey: number }) {
  const [x, setX] = useState<{ k: string; d: Datos } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    rpcReintento<Datos>("dash_funnel", { p_from: from, p_to: to }).then(({ data, error }) => {
      if (!vivo) return;
      setErr(error?.message ?? null);
      if (data) setX({ k: `${from}|${to}`, d: data });
    });
    return () => { vivo = false; };
  }, [from, to, reloadKey]);
  if (x?.k !== `${from}|${to}`) return <div className="vacio">{err ? `No se pudo traer el funnel. Toca Actualizar. (${err})` : "Cargando el funnel…"}</div>;

  const { d } = x, t = d.total, visitas = d.propio ? t.visitas ?? 0 : t.lpv;
  const movil = d.equipo?.find((e) => e.movil)?.visitas ?? 0;
  const cada100 = visitas ? (100 * t.agendas) / visitas : null;
  type Paso = { k: string; n: number; de: number | null; sub: string; corte?: boolean };
  const pasos: Paso[] = [
    ...(d.propio ? [] : [{ k: "Tocaron el anuncio", n: t.clics, de: null, sub: "Clics según Meta" }]),
    { k: "Entraron a la página", n: visitas, de: d.propio ? null : t.clics, sub: `${money(r(t.gasto, visitas))} por visita` },
    ...(d.propio ? [
      { k: "Escucharon el VSL", n: t.play ?? 0, de: visitas, sub: "Tocaron el video para darle sonido" },
      { k: "Vieron la mitad del VSL", n: t.mitad ?? 0, de: t.play ?? 0, sub: "De los que lo escucharon" },
      { k: "Llegaron al calendario", n: t.calendario ?? 0, de: visitas, sub: "De los que entraron" },
    ] : []),
    { k: "Agendaron", n: t.agendas, de: visitas, sub: `De los que entraron. ${money(r(t.gasto, t.agendas))} cada una`, corte: true },
    { k: "Son del nicho", n: t.nicho, de: t.agendas, sub: `De las agendas. ${money(r(t.gasto, t.nicho))} cada una` },
    { k: "Asistieron", n: t.nicho_asistio, de: t.nicho_paso, sub: t.nicho_paso ? "Del nicho, con la llamada ya pasada" : "Ninguna llamada del nicho pasó todavía" },
    { k: "Compraron", n: t.nicho_compro, de: t.nicho_asistio, sub: "Del nicho, de los que asistieron" },
  ];
  const tope = Math.max(1, ...pasos.map((p) => p.n));
  const sem = (d.semanas ?? []).map((s) => ({ ...s, v: (r(s.agendas, s.visitas) ?? 0) * 100 }));
  const antes = (d.semanas ?? []).filter((s) => s.sem < "2026-12-21"), ref = r(antes.reduce((a, s) => a + s.agendas, 0), antes.reduce((a, s) => a + s.visitas, 0));
  const vid = (lp: "larga" | "vsl", play: boolean) => d.video?.find((v) => v.lp === lp && v.play === play) ?? { personas: 0, mitad: 0, agendaron: 0 };
  const videos = (["larga", "vsl"] as const).map((lp) => ({ lp, si: vid(lp, true), no: vid(lp, false) })).filter((v) => v.si.personas + v.no.personas);

  return (
    <div className="fu">
      {err && <p className="error">No se pudo traer lo último: ves los datos anteriores. Toca Actualizar. ({err})</p>}
      <section className="portada">
        <div>
          <h1>{cada100 == null ? "Sin visitas en este período" : `De cada 100 visitas, ${dec(cada100, cada100 < 10 ? 1 : 0).replace(/,0$/, "")} agendan`}</h1>
          <p>{num(t.agendas)} agendas de {num(visitas)} visitas de anuncios, del {fecha(d.desde)} al {fecha(d.hasta)}. {d.propio ? (from < d.inicio ? `La página se mide desde el ${fecha(d.inicio)}: lo anterior no entra aquí. Para verlo, elige un mes anterior.` : visitas ? `${pct(r(movil, visitas))} entra desde el celular.` : "") : `Antes del ${fecha(d.inicio)} no se medía el VSL.`}</p>
        </div>
        <dl className="fu-p">
          {d.propio && <div><dt>Escucharon el VSL</dt><dd>{pct(r(t.play ?? 0, visitas))}</dd><small>{num(t.play)} de {num(visitas)} visitas</small></div>}
          {d.propio && <div><dt>Llegaron al calendario</dt><dd>{pct(r(t.calendario ?? 0, visitas))}</dd><small>{num(t.calendario)} de {num(visitas)} visitas</small></div>}
          <div><dt>Costo por agenda del nicho</dt><dd>{money(r(t.gasto, t.nicho))}</dd><small>{num(t.nicho)} agendas, {money(t.gasto)} invertidos</small></div>
        </dl>
      </section>

      <Panel titulo="Paso por paso" extra={<span className="muted">Solo anuncios</span>}>
        <ol className="fu-e">
          {pasos.map((p) => (
            <li key={p.k} className={p.corte ? "corte" : ""}>
              <div className="fu-n"><b>{p.k}</b><span>{p.sub}</span></div>
              <div className="fu-b" aria-hidden="true"><i style={{ width: `${p.n ? Math.max(0.6, (100 * p.n) / tope) : 0}%` }} /></div>
              <strong>{num(p.n)}</strong>
              <em>{p.de == null ? "" : p.de ? pct(r(p.n, p.de)) : "—"}</em>
            </li>
          ))}
        </ol>
        <p className="nota">Asistieron y compraron son las mismas personas que agendaron en este período. Con todos los rubros: {num(t.asistio)} asistieron y {num(t.compro)} compraron.</p>
      </Panel>

      {d.propio && videos.length > 0 && (
        <Panel titulo="El VSL en cada página" extra={<span className="muted">Arranca solo y sin sonido: cuenta quien lo toca para escucharlo</span>}>
          <Tabla rows={videos} cols={[
            { k: "p", label: "Página", align: "l", get: (v) => <b>{NOMBRE[v.lp]}</b> },
            { k: "v", label: "Entraron", get: (v) => num(v.si.personas + v.no.personas) },
            { k: "s", label: "Lo escucharon", get: (v) => <Frac a={v.si.personas} b={v.si.personas + v.no.personas} /> },
            { k: "m", label: "Llegaron a la mitad", get: (v) => <Frac a={v.si.mitad} b={v.si.personas} /> },
            { k: "a", label: "Agendaron tras escucharlo", get: (v) => <Frac a={v.si.agendaron} b={v.si.personas} /> },
            { k: "n", label: "Agendaron sin escucharlo", get: (v) => (v.lp === "vsl" && !v.no.agendaron ? <span className="muted">No se puede</span> : <Frac a={v.no.agendaron} b={v.no.personas} />) },
          ]} />
          <p className="nota">La mitad son 7:36 vistos con sonido. En la página de solo VSL el calendario se abre solo al llegar ahí.</p>
        </Panel>
      )}

      {d.propio && d.vsl && <Curva v={d.vsl} />}

      {d.ab && <Prueba ab={d.ab} inicio={d.inicio} />}

      <Panel titulo="Conversión semana por semana" extra={<span className="muted">Agendas de cada 100 visitas</span>}>
        <div className="fu-g">
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={sem} margin={{ top: 22, right: 4, left: 4, bottom: 0 }} barCategoryGap="22%">
              <XAxis dataKey="sem" tickFormatter={fecha} tick={{ fill: "#3d4f56", fontSize: 12 }} tickLine={false} axisLine={{ stroke: "#a9b8bd" }} interval="preserveStartEnd" />
              <YAxis hide domain={[0, "dataMax"]} />
              <Tooltip cursor={{ fill: "#f1f5f6" }} content={({ active, payload }) => { const s = payload?.[0]?.payload as (typeof sem)[number] | undefined; return active && s ? <div className="fu-t"><b>{fecha(s.sem)} al {sumar(s.sem, 6)}</b><span>{num(s.agendas)} agendas de {num(s.visitas)} visitas</span><span>{money(s.gasto)} invertidos</span></div> : null; }} />
              <Bar dataKey="v" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {sem.map((s) => <Cell key={s.sem} fill={s.sem >= "2026-12-28" ? "#0d1b20" : "#7fa7b5"} />)}
                <LabelList dataKey="v" position="top" formatter={(v: unknown) => Math.round(Number(v))} style={{ fill: "#0d1b20", fontSize: 13, fontWeight: 650 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="nota">En oscuro, con la página nueva. Entre octubre y el 20/12 fueron {dec((ref ?? 0) * 100)} de cada 100. Aquí se usan las visitas que cuenta Meta, que son menos que las de la página, para comparar todas las semanas igual.</p>
      </Panel>

      <Panel titulo="Por campaña">
        <Tabla rows={d.campanas ?? []} porPagina={12} cols={[
          { k: "c", label: "Campaña", align: "l", get: (c) => <span className="fu-c" title={c.nombre}>{corto(c.nombre)}</span> },
          { k: "g", label: "Inversión", get: (c) => money(c.gasto) },
          { k: "v", label: "Visitas", get: (c) => num(c.visitas) },
          ...(d.propio ? [
            { k: "p", label: "Escucharon el VSL", get: (c: Campana) => <Frac a={c.play ?? 0} b={c.visitas} /> },
            { k: "k", label: "Llegaron al calendario", get: (c: Campana) => <Frac a={c.calendario ?? 0} b={c.visitas} /> },
          ] : []),
          { k: "a", label: "Agendaron", get: (c) => (c.visitas ? <Frac a={c.agendas} b={c.visitas} /> : num(c.agendas)) },
          { k: "n", label: "Del nicho", get: (c) => num(c.nicho) },
          { k: "u", label: "Costo por agenda del nicho", get: (c) => (c.nicho && c.gasto ? money(c.gasto / c.nicho) : "—") },
        ]} />
      </Panel>
    </div>
  );
}

// En qué minuto se van: de los que le dieron sonido, cuántos siguen ahí. Se guarda desde el 31-12, así que son menos que «Escucharon el VSL» de los primeros días.
const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
function Curva({ v }: { v: Vsl }) {
  const xs = (v.puntos ?? []).map((p) => ({ ...p, v: (r(p.n, v.personas) ?? 0) * 100 }));
  const desde = v.desde ? new Date(v.desde).toLocaleString("es", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
  const caida = xs.slice(1).reduce<{ a: number; b: number; n: number } | null>((m, p, i) => (xs[i].n - p.n > (m?.n ?? 0) ? { a: xs[i].t, b: p.t, n: xs[i].n - p.n } : m), null);
  return (
    <Panel titulo="En qué minuto se van del VSL" extra={<span className="muted">{v.personas ? `${num(v.personas)} ${v.personas === 1 ? "persona" : "personas"} con sonido` : "Con sonido"}{desde ? `, desde el ${desde}` : ""}</span>}>
      {!v.personas ? <p className="fu-v">Todavía nadie escuchó el VSL en este período desde que se mide. La curva aparece con la primera persona.</p> : <>
        <p className="fu-v">{v.personas < 10 ? `Pocos casos todavía: ${num(v.terminaron)} de ${num(v.personas)} lo ${v.terminaron === 1 ? "terminó" : "terminaron"}.` : `La mitad se va antes del minuto ${reloj(v.mediana ?? 0)}. ${caida ? `Donde más se van es entre ${reloj(caida.a)} y ${reloj(caida.b)}: ${num(caida.n)} personas.` : ""} Lo ${v.terminaron === 1 ? "terminó" : "terminaron"} ${num(v.terminaron)} de ${num(v.personas)}.`}</p>
        <div className="fu-g">
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={xs} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#e3e9eb" />
              <XAxis dataKey="t" type="number" domain={[0, v.duracion ?? 900]} ticks={Array.from({ length: Math.floor((v.duracion ?? 900) / 120) + 1 }, (_, i) => i * 120)} tickFormatter={reloj} tick={{ fill: "#3d4f56", fontSize: 12 }} tickLine={false} axisLine={{ stroke: "#a9b8bd" }} />
              <YAxis width={42} domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(x) => `${x}%`} tick={{ fill: "#3d4f56", fontSize: 12 }} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ stroke: "#0d1b20", strokeWidth: 1 }} content={({ active, payload }) => { const p = payload?.[0]?.payload as (typeof xs)[number] | undefined; return active && p ? <div className="fu-t"><b>Minuto {reloj(p.t)}</b><span>Siguen {num(p.n)} de {num(v.personas)} ({Math.round(p.v)}%)</span><span>Página larga: {num(p.larga)}. Solo VSL: {num(p.vsl)}</span></div> : null; }} />
              <Area dataKey="v" type="linear" stroke="#1d5b70" strokeWidth={2} fill="#1d5b70" fillOpacity={0.14} isAnimationActive={false} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <p className="nota">Cuántos siguen viendo en cada momento, de los que le dieron sonido. Si alguien vuelve otro día, se suma a lo que ya había visto.</p>
      </>}
    </Panel>
  );
}

// La regla la aprobó Agustín el 26-12: gana la que trae más calificadas de cada 100 visitas. +45 % a las 2 semanas, +35 % a las 3, +25 % a las 4.
function Prueba({ ab, inicio }: { ab: Pagina[]; inicio: string }) {
  const [a, b] = (["larga", "vsl"] as const).map((lp) => ab.find((p) => p.lp === lp));
  if (!a || !b) return null;
  const dias = Math.floor((Date.now() - +new Date(`${inicio}T00:00:00`)) / 864e5);
  const ra = r(a.calificadas, a.visitas) ?? 0, rb = r(b.calificadas, b.visitas) ?? 0, mejor = ra >= rb ? a : b, ventaja = Math.min(ra, rb) > 0 ? Math.max(ra, rb) / Math.min(ra, rb) - 1 : null;
  const pide = dias >= 28 ? 0.25 : dias >= 21 ? 0.35 : 0.45;
  const veredicto = dias < 14 ? `Faltan ${14 - dias} días para la primera lectura (${sumar(inicio, 14)}). Antes no se elige.`
    : ventaja != null && ventaja >= pide ? `Va ganando la ${NOMBRE[mejor.lp].toLowerCase()}: ${pct(ventaja)} más calificadas por visita.`
    : dias >= 28 ? "Empate: la diferencia no alcanza para elegir." : `Todavía sin ganadora: hace falta ${pct(pide)} de ventaja.`;
  const filas: { k: string; f: (p: Pagina) => [number, number] }[] = [
    { k: "Escucharon el VSL", f: (p) => [p.play, p.visitas] },
    { k: "Vieron la mitad", f: (p) => [p.mitad, p.visitas] },
    { k: "Llegaron al calendario", f: (p) => [p.calendario, p.visitas] },
    { k: "Agendaron", f: (p) => [p.agendas, p.visitas] },
    { k: "Calificadas", f: (p) => [p.calificadas, p.visitas] },
    { k: "Del nicho", f: (p) => [p.nicho, p.visitas] },
    { k: "Asistieron", f: (p) => [p.asistio, p.paso] },
    { k: "Compraron", f: (p) => [p.compro, p.asistio] },
  ];
  return (
    <Panel titulo="Qué página funciona mejor" extra={<span className="muted">Mitad y mitad del tráfico, desde el {fecha(inicio)} hasta hoy</span>}>
      <p className="fu-v">{veredicto}</p>
      <table className="t2 fu-ab">
        <thead><tr><th className="l">Paso</th>{[a, b].map((p) => <th key={p.lp}>{p.lp === "larga" ? "Larga" : "Solo VSL"}<small>{num(p.visitas)} visitas</small></th>)}</tr></thead>
        <tbody>{filas.map((x) => <tr key={x.k} className={x.k === "Calificadas" ? "clave" : ""}><td className="l">{x.k}</td>{[a, b].map((p) => { const [n, de] = x.f(p); return <td key={p.lp}><Frac a={n} b={de} /></td>; })}</tr>)}</tbody>
      </table>
      <p className="nota">Se elige por calificadas de cada 100 visitas. En la larga se llega al calendario bajando; en la de solo VSL, después de ver la mitad del video.</p>
    </Panel>
  );
}

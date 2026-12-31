// 30-12-2026 (Agustín): medir la oferta como se debe. A quién se le ofertó, qué plan, cuándo se dijo el precio, si se pidió el pago, qué contestó y qué falta cargar.
import { useMemo, useState } from "react";
import type { DashDatos, Filtros } from "../../lib/metricas";
import { esNicho } from "../../lib/metricas";
import { PLAN, TASAS, TIERS, metaDe, personas, type DatosOferta, type Persona, type Plan } from "../../lib/oferta";
import { ChipTier, Kpi, Panel, Seg, Tabla, dec, fecha, ghlContacto, money, num, pct } from "../ui";
import { ETAPA_CORTA } from "../../lib/metricas";

const r = (a: number, b: number) => (b > 0 ? a / b : null);
const mediana = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const Frac = ({ a, b, meta }: { a: number; b: number; meta?: number }) => { const v = r(a, b); return b ? <><b className={meta == null || b < 5 ? "" : v! >= meta ? "cd-ok" : "cd-mal"}>{pct(v)}</b> <span className="muted">{a}/{b}</span></> : <span className="muted">—</span>; };
const Falta = ({ n, de }: { n: number; de: number }) => (de ? <span className={n ? "cd-falta" : "cd-ok"}>{n ? `${n} de ${de}` : "Completo"}</span> : <span className="muted">—</span>);

export function Oferta({ d, o, f, from, to }: { d: DashDatos; o: DatosOferta | null; f: Filtros; from: string; to: string }) {
  const [quien, setQuien] = useState<"nicho" | "todos">(f.tier === "Todos" ? "nicho" : "todos");
  const [lista, setLista] = useState<"sin" | "con">("sin");
  const todas = useMemo(() => personas(d, o, f, from, to), [d, o, f, from, to]);
  const xs = quien === "nicho" ? todas.filter((x) => esNicho(x.tier)) : todas;
  const m = metaDe(o, from, to) ?? TASAS;
  const of = xs.filter((x) => x.oferta), sin = xs.filter((x) => !x.oferta), compro = xs.filter((x) => x.compro), noCompro = of.filter((x) => !x.compro);
  const duda = sin.filter((x) => x.soloHoja).length;
  const conPago = of.filter((x) => x.pago != null), min = mediana(of.flatMap((x) => (x.minuto == null ? [] : [x.minuto])));
  const cobrado = xs.reduce((a, x) => a + x.cobrado, 0);

  const planes = (["22500", "10000", null] as (Plan | null)[]).map((p) => { const g = xs.filter((x) => (TIERS[x.tier]?.plan ?? null) === p), go = g.filter((x) => x.oferta); return { p, g, go }; }).filter((x) => x.g.length);
  const closers = [...new Set(xs.map((x) => x.closer))].map((c) => { const g = xs.filter((x) => x.closer === c); return { c, g, go: g.filter((x) => x.oferta) }; }).sort((a, b) => b.g.length - a.g.length);
  const conMotivo = noCompro.filter((x) => x.objeciones.length);
  const motivos = Object.entries(conMotivo.flatMap((x) => x.objeciones).reduce<Record<string, number>>((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {})).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
  const orden = (a: Persona, b: Persona) => a.tier.localeCompare(b.tier) || b.dia.localeCompare(a.dia);
  const filas = (lista === "sin" ? sin : noCompro).slice().sort(orden);

  return (
    <div className="pn">
      <div className="of-cab">
        <Seg label="A quién mirar" value={quien} onChange={setQuien} options={[["nicho", "Nicho (T1 a T3)"], ["todos", "Todos"]] as const} />
        <span className="muted">Personas que asistieron en el período elegido</span>
      </div>
      <section className="kpis5">
        <Kpi label="Asistieron" value={num(xs.length)} sub={`${num(todas.length)} con todos los rubros`} />
        <Kpi k="p" ratio={r(of.length, xs.length)} label="Recibieron la oferta" value={pct(r(of.length, xs.length))} sub={`${of.length} de ${xs.length}. Meta ${pct(m.oferta)}${duda ? `. ${duda} por confirmar` : ""}`} tone={xs.length >= 5 && of.length / xs.length < m.oferta ? "alerta" : ""} />
        <Kpi label="Se les pidió el pago" value={conPago.length ? pct(r(conPago.filter((x) => x.pago).length, conPago.length)) : "Sin cargar"} sub={conPago.length ? `${conPago.length} de ${of.length} ofertas con el dato` : `${of.length} ofertas sin el dato`} />
        <Kpi label="Compraron, de los que la recibieron" value={pct(r(compro.length, of.length))} sub={`${compro.length} de ${of.length}. Meta ${pct(m.cierre / m.oferta)}`} tone={of.length >= 5 && compro.length / of.length < m.cierre / m.oferta ? "alerta" : ""} />
        <Kpi label="Cobrado por asistencia" value={money(r(cobrado, xs.length))} sub={`${money(cobrado)} en total`} />
      </section>

      <Panel titulo="La oferta por plan" extra={<span className="muted">US$22.500 desde US$50.000 al mes; US$10.000 por debajo</span>}>
        <Tabla rows={planes} cols={[
          { k: "p", label: "Plan que le toca", align: "l", get: (x) => <b>{x.p ? PLAN[x.p] : "Otro rubro"}</b> },
          { k: "a", label: "Asistieron", get: (x) => num(x.g.length) },
          { k: "o", label: "Recibieron la oferta", get: (x) => <Frac a={x.go.length} b={x.g.length} meta={m.oferta} /> },
          { k: "q", label: "Les ofrecieron ese plan", get: (x) => { const c = x.go.filter((y) => y.plan); return c.length && x.p ? <Frac a={c.filter((y) => y.plan === x.p).length} b={c.length} /> : <span className={x.p ? "cd-falta" : "muted"}>{x.p ? "Sin cargar" : "—"}</span>; } },
          { k: "m", label: "Minuto del precio", get: (x) => { const v = mediana(x.go.flatMap((y) => (y.minuto == null ? [] : [y.minuto]))); return v == null ? <span className="cd-falta">Sin cargar</span> : `${dec(v, 0)} min`; } },
          { k: "v", label: "Compraron, de los que la recibieron", get: (x) => <Frac a={x.g.filter((y) => y.compro).length} b={x.go.length} meta={m.cierre / m.oferta} /> },
          { k: "c", label: "Cobrado", get: (x) => money(x.g.reduce((a, y) => a + y.cobrado, 0)) },
        ]} vacio="Nadie asistió en este período" />
        {min == null && <p className="nota">Plan, minuto del precio y pedido de pago se empiezan a medir cuando el closer los carga: Comercial, «Llamada por llamada», tocar la llamada.</p>}
      </Panel>

      <div className="fila2 of-fila">
        <Panel titulo="Por closer" extra={<span className="muted">Para comparar, 20 asistencias cada uno</span>}>
          <Tabla rows={closers} cols={[
            { k: "c", label: "Closer", align: "l", get: (x) => x.c },
            { k: "a", label: "Asistieron", get: (x) => num(x.g.length) },
            { k: "o", label: "Oferta", get: (x) => <Frac a={x.go.length} b={x.g.length} meta={m.oferta} /> },
            { k: "t", label: "Oferta en T1", get: (x) => { const t = x.g.filter((y) => y.tier === "T1"); return <Frac a={t.filter((y) => y.oferta).length} b={t.length} meta={m.oferta} />; } },
            { k: "v", label: "Compraron", get: (x) => num(x.g.filter((y) => y.compro).length) },
            { k: "k", label: "Cobrado por asistencia", get: (x) => money(r(x.g.reduce((a, y) => a + y.cobrado, 0), x.g.length)) },
          ]} vacio="Nadie asistió en este período" />
        </Panel>
        <Panel titulo="Por qué no compran" extra={<span className="muted">{conMotivo.length} de {noCompro.length} con motivo. Puede haber más de uno</span>}>
          {motivos.length ? <ul className="mot">{motivos.slice(0, 8).map((x) => <li key={x.k}><span>{x.k}</span><i><b style={{ width: `${(x.n / motivos[0].n) * 100}%` }} /></i><em>{x.n}</em></li>)}</ul> : <div className="vacio">Sin motivos cargados</div>}
        </Panel>
      </div>

      <Panel titulo={<Seg label="Lista" value={lista} onChange={setLista} options={[["sin", `Asistieron y no recibieron la oferta · ${sin.length}`], ["con", `La recibieron y no compraron · ${noCompro.length}`]] as const} />} extra={<span className="muted">Primero T1</span>}>
        {lista === "sin" && duda > 0 && <p className="nota arriba">{duda} de {sin.length} figuran con oferta en la planilla y sin oferta en el CRM. Cada closer lo confirma en GHL; mientras tanto cuentan como sin oferta.</p>}
        <Tabla rows={filas} porPagina={12} buscar={(x) => `${x.nombre} ${x.closer}`} csv={lista === "sin" ? "sin-oferta" : "ofertados-sin-compra"} vacio="Nadie en esta lista" cols={[
          { k: "t", label: "Tier", align: "l", get: (x) => <ChipTier t={x.tier} />, csv: (x) => x.tier },
          { k: "n", label: "Lead", align: "l", get: (x) => { const u = ghlContacto(x.contact_id); return u ? <a href={u} target="_blank" rel="noreferrer">{x.nombre}</a> : x.nombre; }, csv: (x) => x.nombre },
          { k: "c", label: "Closer", align: "l", get: (x) => x.closer },
          { k: "d", label: "Asistió", get: (x) => fecha(x.dia) },
          { k: "e", label: "Etapa hoy", align: "l", get: (x) => (x.etapa ? ETAPA_CORTA[x.etapa] ?? x.etapa : "—") },
          { k: "o", label: "Motivo", align: "l", cls: () => "cd-obj", get: (x) => x.objeciones.join(", ") || <span className="cd-falta">Sin cargar</span>, csv: (x) => x.objeciones.join(", ") },
          ...(lista === "sin" ? [{ k: "h", label: "Planilla", align: "l" as const, get: (x: Persona) => (x.soloHoja ? <span className="cd-falta">Dice que sí</span> : "—"), csv: (x: Persona) => (x.soloHoja ? "Dice que sí" : "") }] : []),
          { k: "s", label: "Días desde la llamada", get: (x) => num(x.dias) },
        ]} />
      </Panel>

      <Panel titulo="Qué falta cargar para poder medir" extra={<span className="muted">Por closer, en el período</span>}>
        <Tabla rows={closers} cols={[
          { k: "c", label: "Closer", align: "l", get: (x) => x.c },
          { k: "p", label: "Qué plan ofreció", get: (x) => <Falta n={x.go.filter((y) => !y.plan).length} de={x.go.length} /> },
          { k: "m", label: "Minuto del precio", get: (x) => <Falta n={x.go.filter((y) => y.minuto == null).length} de={x.go.length} /> },
          { k: "g", label: "Si pidió el pago", get: (x) => <Falta n={x.go.filter((y) => y.pago == null).length} de={x.go.length} /> },
          { k: "o", label: "Motivo de no compra", get: (x) => { const n = x.g.filter((y) => !y.compro); return <Falta n={n.filter((y) => !y.objeciones.length).length} de={n.length} />; } },
        ]} vacio="Nadie asistió en este período" />
      </Panel>
    </div>
  );
}

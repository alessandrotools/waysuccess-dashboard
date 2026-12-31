// 30-12-2026 (Agustín): la primera pantalla responde tres cosas: cómo va el mes, qué tier entra y en qué paso se pierde la venta.
import { useMemo, type ReactNode } from "react";
import type { DashDatos, Filtros } from "../../lib/metricas";
import { TASAS, TIERS, agendasAds, embudo, gastoDe, metaDe, parteDelMes, pasos, personas, porSemana, type DatosOferta, type FilaEmbudo } from "../../lib/oferta";
import { hoyISO } from "../../lib/metricas";
import { Barras, ChipTier, Panel, dec, money, num, pct } from "../ui";

const t0 = (m: { costo_agenda: number } | null) => m?.costo_agenda ?? 120; // meta del plan de enero
const r = (a: number, b: number) => (b > 0 ? a / b : null);

function Meta({ label, real, meta, toca, fmt = num, sub, menos }: { label: string; real: number | null; meta?: number | null; toca?: number | null; fmt?: (n: number) => string; sub?: ReactNode; menos?: boolean }) {
  const conMeta = meta != null && real != null;
  const ok = conMeta ? (menos ? real <= meta : toca == null || real >= toca) : null;
  return (
    <div className="mt">
      <div className="mt-l">{label}</div>
      <div className="mt-v">{real == null ? "—" : fmt(real)}{meta != null && <span> {menos ? "tope" : "de"} {fmt(meta)}</span>}</div>
      {conMeta && !menos && <div className="mt-pista" role="img" aria-label={`${pct(real / meta)} de la meta`}><i style={{ width: `${Math.min(100, (real / meta) * 100)}%` }} />{toca != null && <b style={{ left: `${Math.min(100, (toca / meta) * 100)}%` }} />}</div>}
      <div className="mt-s">{conMeta && !menos && toca != null && <span className={ok ? "cd-ok" : "cd-mal"}>{ok ? "Al día" : `Faltan ${fmt(Math.max(0, toca - real))} hoy`}. </span>}{conMeta && menos && real > 0 && <span className={ok ? "cd-ok" : "cd-mal"}>{ok ? "En meta" : "Por encima"}. </span>}{sub}</div>
    </div>
  );
}

const Tasa = ({ a, b, meta }: { a: number; b: number; meta: number }) => {
  const v = r(a, b);
  return <><b className={v == null || b < 5 ? "" : v >= meta ? "cd-ok" : "cd-mal"}>{pct(v)}</b> <span className="muted">{a}/{b}</span></>;
};

export function Panorama({ d, o, f, from, to, verOferta }: { d: DashDatos; o: DatosOferta | null; f: Filtros; from: string; to: string; verOferta?: () => void }) {
  const e = useMemo(() => embudo(d, f, from, to), [d, f, from, to]);
  const sem = useMemo(() => porSemana(o), [o]);
  // Las metas son del total: con un filtro puesto no se comparan. Anuncios se puede partir por tier, no por closer ni fuente.
  const m0 = metaDe(o, from, to), t = m0 ?? TASAS, entero = f.tier === "Todos" && f.closer === "Todos" && f.fuente === "Todas", m = entero ? m0 : null;
  const conAds = f.closer === "Todos" && (f.fuente === "Todas" || f.fuente === "Ads"), tiersAds = f.tier === "Todos" || f.tier === "Nicho" ? ["T1", "T2", "T3"] : [f.tier], deQue = f.tier === "Todos" || f.tier === "Nicho" ? "del nicho" : `de ${f.tier}`;
  const hoy = hoyISO(), dia = !m || hoy < from ? 0 : +(to < hoy ? to : hoy).slice(8), parte = m ? parteDelMes(from.slice(0, 7), dia) : 0;
  const gasto = conAds ? gastoDe(o, from, to) : null, ag = conAds ? agendasAds(o, from, to, tiersAds) : null, todas = agendasAds(o, from, to, Object.keys(TIERS));
  const p = pasos(e.foco, t);
  const duda = useMemo(() => personas(d, o, f.tier === "Todos" ? { ...f, tier: "Nicho" } : f, from, to).filter((x) => x.soloHoja).length, [d, o, f, from, to]);
  const nombreFoco = f.tier === "Todos" || f.tier === "Nicho" ? "del nicho (T1, T2 y T3)" : `de ${f.tier}`;
  const fila = (x: FilaEmbudo, cls = "") => (
    <tr key={x.tier} className={cls}>
      <td className="l">{TIERS[x.tier] ? <><ChipTier t={x.tier} /> <span className="muted tier-q">{TIERS[x.tier].quien}</span></> : <b>{x.tier === "Nicho" ? "Nicho (T1 a T3)" : x.tier}</b>}</td>
      <td>{num(x.agendas)}</td>
      <td><Tasa a={x.asistencias} b={x.agendas_sesion_pasada} meta={t.asistencia} /></td>
      <td><Tasa a={x.ofertas} b={x.asistencias} meta={t.oferta} /></td>
      <td><Tasa a={x.cierres_totales} b={x.asistencias} meta={t.cierre} /></td>
      <td>{money(x.vendido)}</td>
      <td>{money(x.cobrado_total)}</td>
    </tr>
  );
  const nicho = e.filas.filter((x) => /^T[123]$/.test(x.tier)), resto = e.filas.filter((x) => !/^T[123]$/.test(x.tier) && x.agendas + x.asistencias + x.cierres_totales > 0);
  return (
    <div className="pn">
      <section className="mts">
        <Meta label="Clientes" real={e.total.cierres_totales} meta={m?.clientes} toca={m && Math.floor(m.clientes * parte)} sub={`${money(e.total.vendido)} vendidos`} />
        {ag != null && <Meta label={`Agendas ${deQue}, de anuncios`} real={ag} meta={m?.agendas} toca={m && Math.floor(m.agendas * parte)} sub={todas ? `${pct(ag / todas)} de las ${num(todas)} que entraron` : undefined} />}
        {gasto != null && <Meta label={`Costo por agenda ${deQue}`} real={ag ? gasto / ag : null} meta={deQue === "del nicho" ? t0(m0) : null} menos fmt={money} sub={todas ? `Contando todos los rubros, ${money(gasto / todas)}` : undefined} />}
        {gasto != null && <Meta label="Inversión en anuncios" real={gasto} meta={m?.inversion} toca={m && m.inversion * parte} fmt={money} />}
        <Meta label="Cobrado" real={e.total.cobrado_total} fmt={money} sub={gasto && entero ? `${dec(e.total.cobrado_total / gasto)} por cada dólar en anuncios, con todas las fuentes` : undefined} />
      </section>

      <Panel titulo={`Dónde se pierde la venta ${nombreFoco}`} extra={verOferta && <button className="link" onClick={verOferta}>Ver persona por persona</button>}>
        <div className="pasos">
          {p.xs.map((x) => (
            <div key={x.k} className={`paso ${p.primero === x.k ? "primero" : ""}`}>
              <div className="paso-t">{x.titulo}{p.primero === x.k && <em>Primero esto</em>}</div>
              <div className="paso-v">{pct(x.real)} <span>meta {pct(x.meta)}</span></div>
              <div className="mt-pista" role="img" aria-label={`${pct(x.real)} contra una meta de ${pct(x.meta)}`}><i style={{ width: `${Math.min(100, (x.real ?? 0) * 100)}%` }} /><b style={{ left: `${x.meta * 100}%` }} /></div>
              <div className="mt-s">{x.b ? `${x.a} de ${x.b}` : "Sin casos todavía"}{x.faltan > 0 && <>. Con la meta serían <b>{x.faltan} más</b></>}{x.k === "oferta" && duda > 0 && <>. En {duda}, la planilla dice que sí la hubo</>}</div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel titulo="Embudo por tier" extra={<span className="muted">En rojo, por debajo de la meta. Con menos de 5 casos no se marca</span>}>
        <div className="tabla-scroll"><table className="t2 emb">
          <thead><tr><th className="l">Tier</th><th>Agendas</th><th>Asisten</th><th>Reciben la oferta</th><th>Compran, de los que asisten</th><th>Vendido</th><th>Cobrado</th></tr></thead>
          <tbody>{nicho.map((x) => fila(x))}{nicho.length > 1 && fila(e.nicho, "suma")}{resto.map((x) => fila(x, "apagada"))}{e.filas.length > 1 && fila(e.total, "suma")}</tbody>
        </table></div>
        <p className="nota">Todas las fuentes. Cada persona cuenta una vez, con su primera agenda; las ventas, por fecha de cierre. Las tarjetas de anuncios cuentan además a quien volvió a agendar después de 14 días.</p>
      </Panel>

      {o?.agendas_ads && <Panel titulo="Qué tier traen los anuncios, por semana" extra={<span className="muted">Agendas que cuentan, últimas 10 semanas</span>}>
        <div className="grafico alto-240"><Barras data={sem} x="x" series={[{ key: "T1", label: "T1", color: "tono:4", stack: "s" }, { key: "T2", label: "T2", color: "tono:2", stack: "s" }, { key: "T3", label: "T3", color: "tono:0", stack: "s" }, { key: "otro", label: "Otro rubro", color: "#6b6963", stack: "s" }]} /></div>
      </Panel>}
    </div>
  );
}

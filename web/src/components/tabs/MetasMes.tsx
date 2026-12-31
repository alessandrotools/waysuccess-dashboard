// 30-12-2026 (Agustín): en Comercial, lo primero es la meta y qué % llevamos. Cómo levantar lo que falla queda en su pestaña.
// Metas de metas_mes; vendido, de com_metas. Mismas cuentas que Inicio: clientes y vendido de todos los rubros, tasas solo del nicho.
import { useMemo } from "react";
import { FILTROS_VACIOS, esNicho, type DashDatos } from "../../lib/metricas";
import { agendasAds, embudo, fichas, parteDelMes, type DatosOferta } from "../../lib/oferta";
import { Panel, money, num, pct } from "../ui";

interface Fila { k: string; titulo: string; va: string; de: string; logro: number | null; toca: number | null; tono: string; falta: string; clave: string }
const mes = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString("es", { month: "long" });
const n1 = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

export function MetasMes({ d, o, dia, vendidoMeta, abrir }: { d: DashDatos; o: DatosOferta | null; dia: string; vendidoMeta: { mes: string; usd: number } | null; abrir: (c: string) => void }) {
  const ym = dia.slice(0, 7);
  const x = useMemo(() => {
    const orden = [...(o?.metas ?? [])].sort((a, b) => a.mes.localeCompare(b.mes));
    const propia = orden.find((m) => m.mes.slice(0, 7) === ym), m = propia ?? orden.find((y) => y.mes.slice(0, 7) > ym);
    if (!m) return null;
    const e = embudo(d, FILTROS_VACIOS, `${ym}-01`, dia), t = e.total, parte = propia ? parteDelMes(ym, +dia.slice(8)) : null;
    // Mismas personas que el tablero «Lead por lead» de Inicio, para que las dos pantallas digan lo mismo
    const xs = fichas(d, o, FILTROS_VACIOS, `${ym}-01`, dia).filter((y) => esNicho(y.tier)), vino = xs.filter((y) => y.salida !== "novino").length, compro = xs.filter((y) => y.salida === "cliente").length, oferta = compro + xs.filter((y) => y.salida === "nocompro").length;
    const suma = (k: string, titulo: string, v: number, meta: number, clave: string, f: (n: number) => string, falta: (n: number) => string): Fila => {
      const debe = parte == null ? null : Math.floor(meta * parte);
      return { k, titulo, va: f(v), de: `de ${f(meta)}`, logro: v / meta, toca: parte, tono: v >= meta ? "m-ok" : debe == null || parte! < 0.1 ? "" : v >= debe ? "m-ok" : v >= debe * 0.9 ? "m-ojo" : "m-mal", clave, falta: v >= meta ? "Meta cumplida" : debe == null ? `Faltan ${falta(meta - v)}` : v < debe ? `Faltan ${falta(debe - v)} para ir al día` : "Al día" };
    };
    const tasa = (k: string, titulo: string, a: number, b: number, meta: number, clave: string, que: string): Fila => {
      const v = b >= 5 ? a / b : null, mas = Math.ceil(b * meta - a - 1e-9);
      return { k, titulo, va: v == null ? "—" : pct(v), de: `de ${pct(meta)}`, logro: v == null ? null : v / meta, toca: null, tono: v == null ? "" : v >= meta ? "m-ok" : v >= meta * 0.9 ? "m-ojo" : "m-mal", clave, falta: v == null ? (b ? `Pocos casos: ${num(a)} de ${num(b)}` : "Todavía sin casos") : `${num(a)} de ${num(b)} ${que}${mas > 0 ? `. ${mas === 1 ? "Faltó" : "Faltaron"} ${num(mas)}` : ""}` };
    };
    const ag = agendasAds(o, `${ym}-01`, dia), usd = vendidoMeta && vendidoMeta.mes.slice(0, 7) === m.mes.slice(0, 7) ? vendidoMeta.usd : m.vendido;
    const filas = [
      suma("clientes", "Clientes", t.cierres_totales, m.clientes, "cierre", num, (q) => n1(q, "cliente", "clientes")),
      usd ? suma("vendido", "Vendido", t.vendido, Number(usd), "cierre", money, money) : null,
      ag != null ? suma("agendas", "Agendas del nicho", ag, m.agendas, "agendas", num, (q) => n1(q, "agenda", "agendas")) : null,
      tasa("asistencia", "Asistencia", vino, xs.length, Number(m.asistencia), "asistencia", "vinieron"),
      tasa("oferta", "Oferta", oferta, vino, Number(m.oferta), "oferta", "la recibieron"),
      tasa("cierre", "Cierre", compro, vino, Number(m.cierre), "cierre", "compraron"),
    ].filter((y): y is Fila => y != null);
    return { filas, propia: !!propia, mesMeta: mes(m.mes.slice(0, 7)), parte };
  }, [d, o, dia, ym, vendidoMeta]);
  if (!x) return null;
  return (
    <Panel titulo={x.propia ? `Metas de ${mes(ym)}` : `${mes(ym)[0].toUpperCase()}${mes(ym).slice(1)} contra la meta de ${x.mesMeta}`}
      extra={<span className="muted">{x.parte != null ? `La marca es donde hay que ir hoy: ${pct(x.parte)}` : `${mes(ym)[0].toUpperCase()}${mes(ym).slice(1)} no tiene metas cargadas`}</span>}>
      <ul className="metas">
        {x.filas.map((f) => {
          return (
            <li key={f.k} className={f.tono}>
              <div className="m-n"><b>{f.titulo}</b><span><strong>{f.va}</strong> {f.de}</span></div>
              <div className="m-b" role="img" aria-label={`${f.titulo}: ${pct(f.logro)} de la meta`}><i style={{ width: `${Math.min(100, (f.logro ?? 0) * 100)}%` }} />{f.toca != null && f.toca > 0 && f.toca < 1 && <u style={{ left: `${f.toca * 100}%` }} />}</div>
              <div className="m-p">{f.logro == null ? "—" : pct(f.logro)}</div>
              <div className="m-f">{f.falta}{f.tono === "m-mal" && <button type="button" className="link" onClick={() => abrir(f.clave)}>Cómo levantarla</button>}</div>
            </li>
          );
        })}
      </ul>
      <p className="nota">El porcentaje grande es cuánto llevamos de la meta. Asistencia, oferta y cierre son del nicho (T1 a T3); clientes y vendido, de todos.</p>
    </Panel>
  );
}

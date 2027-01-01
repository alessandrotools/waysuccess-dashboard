// 31-12-2026 (Agustín: «no entiendo estos números»): el número grande es el dato real y la meta va al lado. Antes el grande era «cuánto llevamos de la meta» y
// diciembre se comparaba con enero. Sigue el período elegido: el mes contra su meta, un día o una semana contra su parte, y sin metas cargadas solo las tasas.
// Mismas cuentas que Inicio: clientes, vendido y agendas calificadas de todos los rubros; asistencia, oferta y cierre, personas del nicho.
import { useMemo, type ReactNode } from "react";
import { FILTROS_VACIOS, enRango, esNicho, ganadas, type DashDatos } from "../../lib/metricas";
import { CALIFICADAS, TASAS, agendasAds, embudo, fichas, gastoDe, metaPeriodo, type DatosOferta } from "../../lib/oferta";
import { Panel, money, num, pct } from "../ui";

interface Fila { k: string; titulo: string; meta: string; va: string; llena: number | null; marca: number | null; tono: string; detalle: ReactNode; clave: string }
const n1 = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

export function MetasMes({ d, o, from, to, nombre, vendidoMeta, abrir }: { d: DashDatos; o: DatosOferta | null; from: string; to: string; nombre: string; vendidoMeta: { mes: string; usd: number } | null; abrir: (c: string) => void }) {
  const x = useMemo(() => {
    const mp = metaPeriodo(o, from, to), T = mp?.m ?? TASAS, t = embudo(d, FILTROS_VACIOS, from, to).total;
    const xs = fichas(d, o, FILTROS_VACIOS, from, to).filter((y) => esNicho(y.tier)), hay = (s: string) => xs.filter((y) => y.salida === s).length;
    const compro = hay("cliente"), oferta = compro + hay("nocompro"), vino = oferta + hay("sinoferta");
    const suma = (k: string, titulo: string, v: number, total: number | null, clave: string, f: (n: number) => string, falta: (n: number) => string, detalle: string): Fila => {
      const meta = mp && total ? (mp.mes ? total : Math.round(total * mp.parte)) : 0;
      if (!mp || !meta) return { k, titulo, meta: "", va: f(v), llena: null, marca: null, tono: "", detalle, clave };
      const debe = mp.mes ? Math.floor(meta * mp.toca!) : meta, tono = v >= debe ? (debe ? "m-ok" : "") : v >= debe * 0.9 ? "m-ojo" : "m-mal";
      const estado = v >= meta ? "Meta cumplida" : v < debe ? `Faltan ${falta(debe - v)}${mp.mes && debe < meta ? " para ir al día" : ""}` : "Al día";
      return { k, titulo, meta: `Meta ${f(meta)}`, va: f(v), llena: v / meta, marca: mp.mes && mp.toca! < 1 ? mp.toca : null, tono, detalle: `${pct(v / meta)} de la meta. ${estado}. ${detalle}`, clave };
    };
    const tasa = (k: string, titulo: string, a: number, b: number, meta: number, que: string, nada: string): Fila => {
      const pocos = b < 5, v = b ? a / b : null, mas = Math.ceil(b * meta - a - 1e-9);
      return { k, titulo, meta: `Meta ${pct(meta)}`, va: !b ? "—" : pocos ? `${a} de ${b}` : pct(v), llena: pocos ? null : v, marca: pocos ? null : meta, tono: pocos ? "" : v! >= meta ? "m-ok" : v! >= meta * 0.9 ? "m-ojo" : "m-mal", clave: k,
        detalle: !b ? nada : pocos ? "Muy pocos casos para sacar un porcentaje." : `${que} ${num(a)} de ${num(b)}.${mas > 0 ? ` Con ${num(mas)} más se llegaba a la meta.` : ""}` };
    };
    const won = ganadas(d).filter((y) => enRango(y.fecha_cierre, from, to)), tier = new Map((o?.tiers ?? []).flatMap((y) => [[y[0], y[2]], [y[1], y[2]]] as [string, string][]));
    const delNicho = won.filter((y) => esNicho(tier.get(y.contact_id ?? "") ?? tier.get(y.persona))).length, resto = won.length - delNicho;
    const ag = agendasAds(o, from, to, CALIFICADAS), agNicho = agendasAds(o, from, to) ?? 0, gasto = gastoDe(o, from, to), usd = mp ? (vendidoMeta?.mes.slice(0, 7) === from.slice(0, 7) ? vendidoMeta.usd : Number(mp.m.vendido) || null) : null;
    const filas = [
      suma("clientes", "Clientes", t.cierres_totales, mp?.m.clientes ?? null, "cierre", num, (q) => n1(q, "cliente", "clientes"), !won.length ? "" : resto ? `${num(delNicho)} del nicho y ${num(resto)} de otro rubro o sin rubro cargado.` : "Todos del nicho."),
      suma("vendido", "Vendido", t.vendido, usd, "cierre", money, money, `Cobrado ${money(t.cobrado_total)}.`),
      ag != null ? suma("agendas", "Agendas calificadas", ag, mp?.m.agendas ?? null, "agendas", num, (q) => n1(q, "agenda", "agendas"), `De anuncios${ag && gasto ? `, a ${money(gasto / ag)} cada una` : ""}.${ag ? ` ${num(agNicho)} del nicho y ${num(ag - agNicho)} fuera del nicho.` : ""}`) : null,
      tasa("asistencia", "Asistencia", vino, xs.length, Number(T.asistencia), "Vinieron", "No hubo llamadas del nicho en estas fechas."),
      tasa("oferta", "Oferta", oferta, vino, Number(T.oferta), "La recibieron", "Nadie del nicho asistió en estas fechas."),
      tasa("cierre", "Cierre", compro, vino, Number(T.cierre), "Compraron", "Nadie del nicho asistió en estas fechas."),
    ].filter((y): y is Fila => y != null);
    return { filas, mp };
  }, [d, o, from, to, vendidoMeta]);
  return (
    <Panel titulo={x.mp ? `${nombre} contra la meta` : `Cómo fue: ${nombre.charAt(0).toLowerCase()}${nombre.slice(1)}`}
      extra={<span className="muted">{!x.mp ? "Estas fechas no tienen meta de clientes ni de agendas. Las tasas se comparan con las del plan" : x.mp.mes ? "La raya marca dónde hay que estar" : "La meta es la parte del mes que toca en estas fechas"}</span>}>
      <ul className="metas">
        {x.filas.map((f) => (
          <li key={f.k} className={f.tono}>
            <div className="m-n"><b>{f.titulo}</b>{f.meta && <span>{f.meta}</span>}</div>
            <div className="m-p">{f.va}</div>
            {f.llena != null ? <div className="m-b" role="img" aria-label={`${f.titulo}: ${f.va}. ${f.meta}`}><i style={{ width: `${Math.min(100, f.llena * 100)}%` }} />{f.marca != null && f.marca > 0 && <u style={{ left: `${f.marca * 100}%` }} />}</div> : <div className="m-b nada" />}
            <div className="m-f">{f.detalle}{f.tono === "m-mal" && <button type="button" className="link" onClick={() => abrir(f.clave)}>Cómo levantarla</button>}</div>
          </li>
        ))}
      </ul>
      <p className="nota">Asistencia, oferta y cierre cuentan personas del nicho (T1 a T3), una vez cada una; si nadie cargó el resultado, cuenta como que no vino. Clientes, vendido y agendas calificadas, de todos los rubros.</p>
    </Panel>
  );
}

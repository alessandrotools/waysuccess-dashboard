// 28-12-2026 (Agustín): cuando una métrica se rompe, el dashboard dice cómo levantarla. Textos en data/protocolos.json
// (Hormozi y las demás fuentes de la base comercial). Acá solo se mide el estado de cada una y se muestra su protocolo.
import { useEffect } from "react";
import { addDays, iso } from "../../lib/format";
import textos from "../../data/protocolos.json";
import { Panel, Tabla, money, num, pct } from "../ui";
import type { Datos, Tramo } from "./ControlDiario";
import { META, type DatosGestion } from "./Gestion";

type Clave = "contacto" | "mismo_dia" | "asistencia" | "oferta" | "pide_pago" | "cierre" | "proxima_fecha" | "sin_resultado" | "agendas" | "calidad" | "cobrado";
interface Protocolo { clave: string; nombre: string; meta: string; dueno: string; primero: string; causas: { si: string; es: string; haz: string }[]; hoy: string[]; frase: string | null; arreglada: string; si_no: string; fuente: string }
const P = textos as Protocolo[];
export interface Metrica { clave: Clave; estado: "mal" | "falta" | "ver" | "ok" | "poco"; valor: string; lee: string; titulo: string; quien: string }
const ESTADO: Record<Metrica["estado"], [string, string]> = { mal: ["Rota", "cd-mal"], falta: ["Falta el dato", "cd-falta"], ver: ["Revisar", "cd-falta"], ok: ["En meta", "cd-ok"], poco: ["Pocos casos", "muted"] };

const TZ = "America/Santiago";
const diaDe = (s: string) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
const r = (a: number, b: number) => (b > 0 ? a / b : null);
const cuenta = (xs: { closer: string }[]) => Object.entries(xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x.closer]: (m[x.closer] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(", ");

/** Estado de las 11 métricas, en el orden en que conviene atacarlas: primero el dato, después la cadena de punta a punta. */
export function medir(d: Datos, g: DatosGestion | null, dia: string, calificadas: { van: number | null; meta: number | null; toca: number | null }): Metrica[] {
  const sem = d.tramos.find((x) => x.tramo === "sem" && x.clave === "Total");
  const cl = d.tramos.filter((x) => x.tramo === "sem" && x.clave !== "Total");
  const por = (f: (t: Tramo) => [number, number]) => cl.map((t) => [t.clave, ...f(t)] as const).filter((x) => x[2] > 0).map(([c, a, b]) => `${c} ${a}/${b}`).join(", ");
  const desde = iso(addDays(new Date(`${dia}T12:00:00`), -6));
  const L: Metrica[] = [];
  const pon = (clave: Clave, estado: Metrica["estado"], valor: string, titulo: string, lee: string, quien = "") => L.push({ clave, estado, valor, titulo, lee, quien });

  const sr = d.pendientes.filter((p) => p.falta === "Resultado"), sf = d.pendientes.filter((p) => p.falta !== "Resultado");
  pon("sin_resultado", sr.length ? "mal" : "ok", num(sr.length), `${sr.length} ${sr.length === 1 ? "llamada" : "llamadas"} sin resultado en 14 días`, "Hasta que estén, la asistencia es aproximada.", cuenta(sr));

  const ag = (g?.agendas ?? []).filter((a) => !a.cancelada), agSem = ag.filter((a) => diaDe(a.creada) >= desde), agAnt = ag.filter((a) => diaDe(a.creada) < desde);
  if (g) {
    const med = agSem.filter((a) => a.minutos != null), bien = med.filter((a) => a.minutos! <= META.minutos).length, tarde = med.filter((a) => a.minutos! > META.alarma).length;
    if (!agSem.length) pon("contacto", "poco", "—", "Sin agendas nuevas en 7 días", "");
    else if (!med.length) pon("contacto", "falta", "Sin cargar", "Minutos al primer contacto: sin cargar", `${agSem.length} agendas en 7 días y ninguna tiene los minutos.`, "Laura");
    else pon("contacto", bien / med.length < 0.8 || tarde ? "mal" : "ok", `${bien} de ${med.length} en ${META.minutos} min`, `Contacto: ${bien} de ${med.length} en ${META.minutos} minutos o menos`, `${tarde} en más de ${META.alarma}. ${agSem.length - med.length} sin cargar.`, "Laura");
    const mismo = (xs: typeof ag) => r(xs.filter((a) => diaDe(a.creada) === diaDe(a.llamada)).length, xs.length), a = mismo(agSem), b = mismo(agAnt);
    pon("mismo_dia", agSem.length < 10 || agAnt.length < 10 || a == null || b == null ? "poco" : a < b ? "mal" : "ok", pct(a), `Agendas para el mismo día: bajó a ${pct(a)}`, `La semana anterior, ${pct(b)}. Son ${agSem.length} agendas en 7 días.`, "Laura");
  }
  if (sem) {
    const con = sem.asistio + sem.no_vino, as = r(sem.asistio, con), base = sem.asistio - sem.oferta_sin_dato, of = r(sem.oferta, base), pg = sem.asistio - sem.pago_sin_dato, ci = r(sem.cierres, sem.asistio);
    pon("asistencia", as == null ? "poco" : as < META.asistencia ? "mal" : "ok", as == null ? "—" : `${pct(as)} (${sem.asistio}/${con})`, `Asistencia en ${pct(as)}, meta ${pct(META.asistencia)}`, `Vinieron ${sem.asistio} de ${con} con resultado cargado en 7 días.`, por((t) => [t.asistio, t.asistio + t.no_vino]));
    pon("oferta", of == null ? "poco" : of < META.oferta ? "mal" : "ok", of == null ? "—" : `${pct(of)} (${sem.oferta}/${base})`, `Oferta en ${pct(of)}, meta ${pct(META.oferta)}`, `La recibieron ${sem.oferta} de ${base} que asistieron en 7 días.`, por((t) => [t.oferta, t.asistio - t.oferta_sin_dato]));
    pon("pide_pago", !sem.oferta ? "poco" : !pg ? "falta" : sem.pidio_pago < Math.min(sem.oferta, pg) ? "mal" : "ok", !sem.oferta ? "—" : !pg ? "Sin cargar" : `${sem.pidio_pago} de ${sem.oferta}`, pg ? `Pidió el pago en ${sem.pidio_pago} de ${sem.oferta} ofertas` : "Pidió el pago: sin cargar", `${sem.pago_sin_dato} asistencias de 7 días sin ese dato.`, por((t) => [t.pidio_pago, t.oferta]));
    pon("cierre", sem.asistio < 10 ? "poco" : ci! < META.cierre ? "mal" : "ok", ci == null ? "—" : `${pct(ci)} (${sem.cierres}/${sem.asistio})`, sem.cierres ? `Cierre en ${pct(ci)}, mínimo ${pct(META.cierre)}` : `Ningún cierre en ${sem.asistio} asistencias de 7 días`, `${sem.oferta} recibieron la oferta. Mirar objeción y pedido de pago, llamada por llamada.`, por((t) => [t.cierres, t.asistio]));
  }
  pon("proxima_fecha", sf.length ? "mal" : "ok", num(sf.length), `${sf.length} ${sf.length === 1 ? "oportunidad" : "oportunidades"} sin próxima fecha`, "Asistieron en los últimos 14 días y siguen abiertas.", cuenta(sf));
  if (g) {
    if (calificadas.van != null && calificadas.meta != null && calificadas.toca != null) pon("agendas", calificadas.van < calificadas.toca ? "mal" : "ok", `${num(calificadas.van)} de ${num(calificadas.meta)}`, `${num(calificadas.van)} agendas calificadas de ads en el mes`, `A esta altura tocan ${num(calificadas.toca)} para llegar a ${num(calificadas.meta)}.`);
    const vino = g.llamadas.filter((x) => x.resultado === "asistio"), obj = vino.filter((x) => x.objecion || x.cerro), sin = obj.filter((x) => /capacidad de pago|socio|no califica/i.test(x.objecion ?? ""));
    pon("calidad", obj.length < 10 ? "poco" : sin.length / obj.length > 0.1 ? "mal" : "ok", obj.length ? `${obj.length - sin.length} de ${obj.length} listos` : "—", `${sin.length} de ${obj.length} llegaron sin dinero o sin quien decide`, `Según la objeción cargada en 14 días. ${vino.length - obj.length} asistencias no la tienen.`, cuenta(sin));
  }
  const ve = d.ventas_mes.reduce((a, x) => ({ v: a.v + Number(x.vendido), c: a.c + Number(x.cobrado) }), { v: 0, c: 0 });
  pon("cobrado", !ve.v ? "poco" : ve.c < ve.v ? "ver" : "ok", ve.v ? `${money(ve.c)} de ${money(ve.v)}` : "—", `Cobrado ${money(ve.c)} de ${money(ve.v)} vendidos en el mes`, "Si es en cuotas, comprobar que no haya ninguna vencida.");
  return L;
}

export function FichaProtocolo({ clave, m, onClose }: { clave: string; m?: Metrica; onClose: () => void }) {
  const p = P.find((x) => x.clave === clave);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  if (!p) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer cp" role="dialog" aria-label={`Cómo levantar: ${p.nombre}`}>
        <header><div><h2>{p.nombre}</h2><p className="muted">Meta: {p.meta}</p></div><button className="link" onClick={onClose} autoFocus>Cerrar</button></header>
        {m && <p className="cp-hoy"><b className={ESTADO[m.estado][1]}>{m.valor}</b> {m.lee}{m.quien && <span className="muted"> Por persona: {m.quien}.</span>}</p>}
        <p><b>Responde:</b> {p.dueno}</p>
        <section><h3>1. Antes de culpar a alguien</h3><p>{p.primero}</p></section>
        <section><h3>2. Encontrá la causa, en este orden</h3>
          <ol className="cp-causas">{p.causas.map((c) => <li key={c.si}><b>{c.si}</b><span className="muted">{c.es}</span><span>{c.haz}</span></li>)}</ol></section>
        {p.frase && <section><h3>La frase que más la mueve</h3><blockquote>«{p.frase}»</blockquote></section>}
        <section><h3>3. Hacelo hoy</h3><ol>{p.hoy.map((x) => <li key={x}>{x}</li>)}</ol></section>
        <section><h3>4. Se da por levantada</h3><p>{p.arreglada}</p></section>
        <section><h3>5. Si en 7 días no se mueve</h3><p>{p.si_no}</p></section>
        <p className="muted cp-fuente">Fuente: {p.fuente}</p>
      </div>
    </div>
  );
}

export function Protocolos({ metricas, abrir }: { metricas: Metrica[]; abrir: (c: string) => void }) {
  return (
    <Panel titulo="Cómo levantar cada métrica" extra={<span className="muted">En el orden en que se atacan. Toca una para ver el protocolo.</span>}>
      <Tabla rows={metricas} porPagina={12} onRow={(x) => abrir(x.clave)} cols={[
        { k: "n", label: "Métrica", align: "l", get: (x) => <button className="link" onClick={(e) => { e.stopPropagation(); abrir(x.clave); }}>{P.find((p) => p.clave === x.clave)?.nombre}</button> },
        { k: "e", label: "Estado", align: "l", get: (x) => <span className={ESTADO[x.estado][1]}>{ESTADO[x.estado][0]}</span> },
        { k: "v", label: "Hoy", get: (x) => x.valor },
        { k: "m", label: "Meta", align: "l", cls: () => "cd-obj", get: (x) => P.find((p) => p.clave === x.clave)?.meta },
        { k: "q", label: "Responde", align: "l", cls: () => "cd-obj", get: (x) => P.find((p) => p.clave === x.clave)?.dueno },
      ]} />
      <p className="nota">Una por vez: se empieza por la primera que esté rota. Sin el dato cargado, lo que sigue engaña.</p>
    </Panel>
  );
}

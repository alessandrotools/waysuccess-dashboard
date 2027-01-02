import { Logo } from "./components/Logo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, rpcReintento } from "./lib/supabase";
import { iso, addDays } from "./lib/format";
import { FECHA_INICIO_DATOS, FILTROS_VACIOS, opcionesFiltros, type DashDatos, type Filtros } from "./lib/metricas";
import { BASE, PaletaContext, escala, varsPestana } from "./lib/paleta";
import { TierContext, aplicar, type DatosOferta } from "./lib/oferta";
import { Oferta } from "./components/tabs/Oferta";
import { Resumen } from "./components/tabs/Resumen";
import { Equipo } from "./components/tabs/Equipo";
import { Seguimientos } from "./components/tabs/Seguimientos";
import { Metas } from "./components/tabs/Metas";
import { Cobranza } from "./components/tabs/Cobranza";
import { Ads } from "./components/tabs/Ads";
import { Funnel } from "./components/tabs/Funnel";
import { ControlDiario } from "./components/tabs/ControlDiario";
import { Organico } from "./components/tabs/Organico";
import { CentroComercial } from "./components/CentroComercial";
import { ConectarFathom } from "./components/ConectarFathom";
import { CrearClave } from "./components/CrearClave";
import { Candado } from "./components/ResultadoLlamada";

// 02-01-2027: «Seguimientos» se abre dentro de GHL con ?tab=seguimientos&embed=1, sin el menú del dashboard
const EMBED = new URLSearchParams(location.search).has("embed");

export default function App() {
  const token = location.hash.match(/^#fathom=([a-f0-9]{40,})$/)?.[1]; // enlace personal de cada closer: no pide entrar al dashboard
  const clave = location.hash.match(/^#clave=([a-f0-9]{64})$/)?.[1]; // enlace personal para crear la contraseña
  if (clave) return <CrearClave token={clave} />;
  return token ? <ConectarFathom token={token} /> : <Panel />;
}

function Panel() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="center muted">Cargando…</div>;
  return session ? <Dashboard email={session.user.email ?? ""} /> : <Login />;
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setErr("Email o contraseña incorrectos.");
    setBusy(false);
  };
  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand"><Logo /></div>
        <p className="muted">Dashboard comercial y de anuncios</p>
        <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {err && <p className="error">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
      </form>
    </div>
  );
}

// ───────── Período ─────────
type Preset = "today" | "yesterday" | "7" | "14" | "30" | "month" | "all" | "custom" | `20${number}-${number}`; // 2026-11 = ese mes entero
// 30-12 (Agustín): los de siempre, a un toque; los meses por su nombre y lo demás en la lista de al lado
const RAPIDOS: [Preset, string][] = [["today", "Hoy"], ["yesterday", "Ayer"], ["7", "7 días"], ["month", "Este mes"]];
const OTROS: [Preset, string][] = [["14", "Últimos 14 días"], ["30", "Últimos 30 días"], ["all", "Todo desde octubre de 2026"]];
const esMes = (p: string): p is `20${number}-${number}` => /^20\d\d-(0[1-9]|1[0-2])$/.test(p) && p >= FECHA_INICIO_DATOS.slice(0, 7) && p < iso(new Date()).slice(0, 7);
const mesesAnteriores = () => { const t = new Date(), xs: Preset[] = []; for (let k = 1; ; k++) { const m = iso(new Date(t.getFullYear(), t.getMonth() - k, 1)).slice(0, 7); if (!esMes(m)) return xs; xs.push(m); } };
const nombreMes = (ym: string) => { const x = new Date(`${ym}-15T12:00:00`).toLocaleDateString("es", { month: "long" }); return `${x[0].toUpperCase()}${x.slice(1)}${ym.slice(0, 4) === String(new Date().getFullYear()) ? "" : ` ${ym.slice(0, 4)}`}`; };
const TIER_TXT: Record<string, string> = { Nicho: "Nicho (T1 a T3)", T1: "T1: nicho, 50k o más", T2: "T2: nicho, 20k a 50k", T3: "T3: nicho, hasta 20k", T4: "T4: otro rubro, 50k o más", Fuera: "Fuera de tiers" };
const clamp = (d: string) => (d < FECHA_INICIO_DATOS ? FECHA_INICIO_DATOS : d);
function rangeFor(p: Preset): [string, string] {
  const t = new Date();
  switch (p) {
    case "today": return [iso(t), iso(t)];
    case "yesterday": return [iso(addDays(t, -1)), iso(addDays(t, -1))];
    case "month": return [clamp(iso(new Date(t.getFullYear(), t.getMonth(), 1))), iso(t)];
    case "all": return [FECHA_INICIO_DATOS, iso(t)]; // Histórico = desde el 01/10/2026
    case "7": case "14": case "30": return [clamp(iso(addDays(t, -(Number(p) - 1)))), iso(t)];
    default: return [clamp(`${p}-01`), iso(new Date(+p.slice(0, 4), +p.slice(5, 7), 0))];
  }
}

// ───────── Pestañas ─────────
// 16-11 (dueño): fuera Tendencias, Ciclo, Clientes, Números, Gráficos y Hoy (Hoy ya es un filtro de período)
type Tab = "funnel" | "oferta" | "diario" | "resumen" | "equipo" | "seguimientos" | "metas" | "cobranza" | "ads" | "organico" | "centro";
const TABS: [Tab, string][] = [
  ["resumen", "Inicio"], ["oferta", "Oferta"], ["diario", "En vivo"], ["seguimientos", "Seguimientos"], ["equipo", "Equipo"], ["metas", "Metas"], ["cobranza", "Cobranza"], ["ads", "Anuncios"], ["funnel", "Funnel"], ["organico", "Orgánico"], ["centro", "Centro comercial"],
];
// 02-01-2027 (Agustín): el menú queda en Comercial y Marketing; lo demás va adentro. Inicio y Oferta salen del menú (el código queda).
const GRUPOS: [string, Tab[]][] = [["Inicio", ["resumen", "oferta"]], ["Comercial", ["diario", "seguimientos", "equipo", "metas", "cobranza", "centro"]], ["Marketing", ["ads", "funnel", "organico"]]];
const SIN_PERIODO: Tab[] = ["centro", "diario"]; // Comercial usa el mismo período, pero lo muestra solo en las vistas que lo usan

// ───────── Estado en la URL (filtros, pestaña y período se comparten con el enlace) ─────────
function leerURL() {
  const q = new URLSearchParams(location.search);
  const pq0 = q.get("p") ?? "", pq = (pq0 === "lastmonth" ? mesesAnteriores()[0] ?? "month" : pq0) as Preset;
  const dia = q.get("tab") === "diario" && !pq0 ? q.get("dia") ?? "" : ""; // enlaces viejos del calendario: ?tab=diario&dia=2026-12-28
  const preset: Preset = /^\d{4}-\d\d-\d\d$/.test(dia) ? "custom" : pq === "custom" || esMes(pq) || [...RAPIDOS, ...OTROS].some(([k]) => k === pq) ? pq : "month"; // 30-12: abre en el mes; con Hoy salía todo en cero
  const [f0, t0] = dia && preset === "custom" ? [dia, dia] : rangeFor(preset === "custom" ? "today" : preset);
  const viejo: Record<string, Tab> = { comercial: "diario", resumen: "diario", oferta: "diario" };
  const tabQ = q.get("tab") ?? "";
  return {
    tab: (viejo[tabQ] ?? (TABS.some(([k]) => k === tabQ) ? tabQ : "diario")) as Tab,
    preset, conPeriodo: !!pq0 || !!dia,
    from: preset === "custom" ? clamp(q.get("desde") || f0) : f0,
    to: preset === "custom" ? q.get("hasta") || t0 : t0,
    f: { producto: "Todos", closer: q.get("closer") || "Todos", tier: q.get("tier") || "Todos", fuente: q.get("fuente") || "Todas" } as Filtros,
  };
}

export function Dashboard({ email }: { email: string }) {
  const ini = useMemo(leerURL, []);
  const [tab, setTab] = useState<Tab>(ini.tab);
  const [preset, setPreset] = useState<Preset>(ini.preset);
  const [[from, to], setRange] = useState<[string, string]>([ini.from, ini.to]);
  const [f, setF] = useState<Filtros>(ini.f);
  const [crudo, setD] = useState<DashDatos | null>(null);
  const [oferta, setOferta] = useState<DatosOferta | null>(null);
  const d = useMemo(() => (crudo ? aplicar(crudo, oferta) : null), [crudo, oferta]);
  const tiers = useMemo(() => new Map((oferta?.tiers ?? []).map((t) => [t[0], t[2]])), [oferta]);
  const [err, setErr] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [autoKey, setAutoKey] = useState(0); // recarga sola de los datos, sin reiniciar lo que se esté escribiendo
  const [refreshing, setRefreshing] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const versionNueva = useVersionNueva();

  // Datos crudos (una sola foto para todas las pestañas)
  useEffect(() => {
    let vivo = true;
    // Las dos juntas: sin los tiers la primera pantalla mostraría números sin clasificar
    Promise.all([rpcReintento("dash_datos"), rpcReintento<DatosOferta>("dash_oferta")]).then(([{ data, error }, of]) => {
      if (!vivo) return;
      setErr(error?.message ?? of.error?.message ?? null);
      if (of.data) setOferta(of.data);
      if (data) {
        const dd = data as DashDatos;
        // 16-11: el 15-11 se crearon en GHL 9 oportunidades "Ganadas" duplicadas de clientes de octubre, sin email ni teléfono
        // y sin fecha de cierre (caían el 15-11 e inflaban noviembre de 3 a 12). Una oportunidad sin contacto no cuenta.
        dd.opps = dd.opps.filter((o) => o.email || o.telefono);
        setD(dd);
      }
    });
    return () => { vivo = false; };
  }, [reloadKey, autoKey]);

  // 26-11 (Agustín): solo quien tiene vista_total (nitsuga442) ve Equipo, Ads y Orgánico; los demás owners ven solo Resumen.
  // La base también lo exige (report, cierres, ads_show_rate, agendas_calificadas y org_* devuelven vacío sin vista_total).
  const [vistaTotal, setVistaTotal] = useState(false);
  const [vistaLista, setVistaLista] = useState(false);
  useEffect(() => { supabase.rpc("mi_vista").then(({ data }) => { setVistaTotal(!!(data as { total?: boolean } | null)?.total); setVistaLista(true); }); }, []);
  const rol = d?.rol ?? null;
  const esOwner = rol === "owner" && vistaTotal;
  // Un closer ve solo lo suyo: el filtro Closer queda fijo en él (la base también lo filtra)
  const fEf: Filtros = useMemo(() => (d?.closer_fijo ? { ...f, closer: d.closer_fijo } : f), [f, d?.closer_fijo]);
  // 17-11 (dueño + Rod): dashboard ejecutivo = Resumen · Equipo · Ads (lo que se revisa los lunes; solo owners).
  // Closer: solo sus números (Equipo filtrado a él) + sus seguimientos y cobranza. Laura (finanzas): lo operativo,
  // hasta que Rod lo monte en su project tracker.
  const PORROL: Record<string, Tab[]> = {
    owner: vistaTotal ? ["diario", "seguimientos", "equipo", "ads", "funnel", "organico"] : ["resumen"], // 26-11: Orgánico = atribución por pieza; vista total solo Agustín
    closer: ["diario", "seguimientos", "equipo", "cobranza"],
    finanzas: ["diario", "seguimientos", "equipo", "metas", "cobranza"],
  };
  const permitidas = PORROL[rol ?? ""] ?? [];
  const tabs = TABS.filter(([k]) => permitidas.includes(k)).map(([k, l]) => [k, rol === "closer" && k === "equipo" ? "Mis números" : k === "diario" && rol === "closer" ? "Mis llamadas" : k === "diario" && rol === "finanzas" ? "Mis agendas" : l] as [Tab, string]);
  const grupos = GRUPOS.map(([g, ks]) => [g, tabs.filter(([k]) => ks.includes(k))] as const).filter(([, ts]) => ts.length);
  const dentro = grupos.find(([, ts]) => ts.some(([k]) => k === tab))?.[1] ?? [];
  const ir = (k: Tab) => { setTab(k); scrollTo(0, 0); };
  useEffect(() => { if (rol && vistaLista && !permitidas.includes(tab) && permitidas.length) setTab(permitidas[0]); }, [rol, vistaTotal, vistaLista]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (preset !== "custom") setRange(rangeFor(preset)); }, [preset]);

  // Sincroniza la URL
  useEffect(() => {
    const q = new URLSearchParams();
    q.set("tab", tab); q.set("p", preset); if (EMBED) q.set("embed", "1");
    if (preset === "custom") { q.set("desde", from); q.set("hasta", to); }
    if (f.closer !== "Todos") q.set("closer", f.closer);
    if (f.tier !== "Todos") q.set("tier", f.tier);
    if (f.fuente !== "Todas") q.set("fuente", f.fuente);
    if (tab === "diario") for (const k of ["vista", "persona", "metrica"]) { const v = new URLSearchParams(location.search).get(k); if (v) q.set(k, v); } // Comercial maneja su vista
    history.replaceState(null, "", `${location.pathname}?${q}`);
  }, [tab, preset, from, to, f]);

  // Actualizar: GHL se carga solo cada 20 min y Meta cada 30 (31-12); el botón es para no esperar. Dispara sync GHL + sync Meta; al terminar GHL la base corre el cálculo (refresh_comercial).
  // Progreso con refresh_estado. Un segundo clic (o otra pestaña) se une al que está corriendo.
  type Paso = "…" | "✓" | "✗";
  const [prog, setProg] = useState<{ ghl: Paso; meta: Paso; calc: Paso } | null>(null);
  const [ultimaAct, setUltimaAct] = useState<string | null>(null);
  const corriendo = useRef(false);
  useEffect(() => { supabase.rpc("refresh_estado").then(({ data }) => setUltimaAct(((data as { ultima?: string } | null)?.ultima) ?? null)); }, [reloadKey]);
  // 02-01 (Agustín): lo que mueve otra persona se ve sin recargar. Cada minuto se pregunta si la base recalculó; solo entonces se vuelven a pedir los datos.
  const vistaAct = useRef<string | null>(null);
  useEffect(() => { if (ultimaAct) vistaAct.current = ultimaAct; }, [ultimaAct]);
  useEffect(() => {
    const mirar = async () => {
      if (document.visibilityState !== "visible" || corriendo.current) return;
      const { data } = await supabase.rpc("refresh_estado");
      const u = (data as { ultima?: string } | null)?.ultima;
      if (u && vistaAct.current && u !== vistaAct.current) { setUltimaAct(u); setAutoKey((k) => k + 1); }
    };
    const id = setInterval(mirar, 60_000);
    document.addEventListener("visibilitychange", mirar);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", mirar); };
  }, []);
  const refresh = useCallback(async () => {
    if (corriendo.current) return;
    corriendo.current = true;
    setRefreshing(true);
    setProg({ ghl: "…", meta: "…", calc: "…" });
    // 31-12: la función "actualizar" pide GHL y Meta al momento; refresh_now queda de respaldo (su cola podía esperar hasta 1 minuto)
    const { data: act } = await supabase.functions.invoke<{ inicio?: string }>("actualizar").catch(() => ({ data: null }));
    const ini = act?.inicio ?? (await supabase.rpc("refresh_now")).data as string | null;
    if (ini) {
      const tope = Date.now() + 120_000;
      let metaVista = false;
      while (Date.now() < tope) {
        await new Promise((r) => setTimeout(r, 1500));
        const { data } = await supabase.rpc("refresh_estado", { p_inicio: ini });
        const e = (data ?? {}) as { ghl?: { ok: boolean | null; at: string | null } | null; meta?: { ok: boolean | null; at: string | null } | null; calculo_at?: string | null; calculo_error?: string | null; ultima?: string | null };
        const paso = (x?: { ok: boolean | null; at: string | null } | null): Paso => (x?.at ? (x.ok ? "✓" : "✗") : "…");
        const p = { ghl: paso(e.ghl), meta: paso(e.meta), calc: (e.calculo_at ? (e.calculo_error ? "✗" : "✓") : "…") as Paso };
        setProg(p);
        if (p.meta === "✓" && p.calc === "…" && !metaVista) { metaVista = true; setReloadKey((k) => k + 1); } // la inversión se ve apenas llega, sin esperar a GHL
        if (e.ultima) setUltimaAct(e.ultima);
        if (p.calc !== "…" && p.meta !== "…") break;
      }
    }
    setRefreshing(false);
    corriendo.current = false;
    setReloadKey((k) => k + 1);
    setTimeout(() => setProg(null), 6000);
  }, []);

  const opts = d ? opcionesFiltros(d) : { closers: [], tiers: ["Nicho", "T1", "T2", "T3", "T4", "Fuera"], fuentes: ["Ads", "Orgánico", "Referidos", "Afiliados"] };
  const hayFiltros = (!d?.closer_fijo && f.closer !== "Todos") || f.tier !== "Todos" || f.fuente !== "Todas";
  const fechaHora = (x: string) => new Date(x).toLocaleString("es", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
  const ultima = d?.sync?.ghl ? new Date(d.sync.ghl).toLocaleString("es", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  const props = d ? { d, f: fEf, from, to } : null;

  const periodo = (
    <>
      <span className="seg" role="group" aria-label="Período">
        {RAPIDOS.map(([p, l]) => <button key={p} aria-pressed={preset === p} className={preset === p ? "on" : ""} onClick={() => setPreset(p)}>{l}</button>)}
      </span>
      <select className={`fl ${RAPIDOS.some(([p]) => p === preset) ? "" : "on"}`} aria-label="Otro período" value={RAPIDOS.some(([p]) => p === preset) ? "" : preset} onChange={(e) => setPreset(e.target.value as Preset)}>
        <option value="" disabled hidden>Otro período</option>
        <optgroup label="Meses">{mesesAnteriores().map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</optgroup>
        <optgroup label="Más">{OTROS.map(([p, l]) => <option key={p} value={p}>{l}</option>)}<option value="custom">Elegir fechas</option></optgroup>
      </select>
      {preset === "custom" && <span className="fl-fechas">
        <input type="date" aria-label="Desde" value={from} min={FECHA_INICIO_DATOS} onChange={(e) => { const v = e.target.value; if (v >= FECHA_INICIO_DATOS) setRange([v, to < v ? v : to]); }} />
        <span>a</span>
        <input type="date" aria-label="Hasta" value={to} min={FECHA_INICIO_DATOS} onChange={(e) => { const v = e.target.value; if (v >= FECHA_INICIO_DATOS) setRange([from > v ? v : from, v]); }} />
      </span>}
    </>
  );

  return (
    <TierContext.Provider value={tiers}>
    <PaletaContext.Provider value={escala(BASE[tab])}>
    <div className={`app ${EMBED ? "embed" : ""}`} data-tab={tab} style={varsPestana(tab) as React.CSSProperties}>
      <Candado alCargar={() => setReloadKey((k) => k + 1)} />
      <aside className="menu">
        <span className="marca"><Logo /></span>
        <nav role="tablist" aria-label="Sección">
          {grupos.map(([g, ts]) => { const on = ts.some(([k]) => k === tab); return <button key={g} role="tab" aria-selected={on} className={on ? "on" : ""} onClick={() => on || ir(ts[0][0])}>{g}</button>; })}
        </nav>
        <div className="cuenta">
          <span title={`GHL: ${ultima}`}>{prog ? `GHL ${prog.ghl} Meta ${prog.meta} Cálculo ${prog.calc}` : <>GHL {ultimaAct ? fechaHora(ultimaAct) : ultima}{esOwner && d?.sync?.meta && <><br />Anuncios {fechaHora(d.sync.meta)}</>}</>}</span>
          <button onClick={refresh} disabled={refreshing}>{refreshing ? "Actualizando…" : "Actualizar"}</button>
          <button onClick={() => setShowPw((v) => !v)} title={email}>Contraseña</button>
          <button onClick={() => supabase.auth.signOut()}>Salir</button>
        </div>
      </aside>
      <div className="lienzo">
      {!EMBED && dentro.length > 1 && <nav className="sub-nav" role="tablist" aria-label="Vistas">{dentro.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => ir(k)}>{l}</button>)}</nav>}
      <header>
        <div className="barra-2">
          {!SIN_PERIODO.includes(tab) && tab !== "seguimientos" && periodo}
          {/* Comercial tiene sus propios filtros en cada vista; en Funnel la visita todavía no tiene closer ni tier */}
          {tab !== "diario" && tab !== "funnel" && <span className="fl-grupo">
            {!d?.closer_fijo && <select className={`fl ${f.closer !== "Todos" ? "on" : ""}`} aria-label="Closer" value={f.closer === "Todos" ? "" : f.closer} onChange={(e) => setF({ ...f, closer: e.target.value })}><option value="" disabled hidden>Closer</option><option value="Todos">Todos</option>{opts.closers.map((c) => <option key={c}>{c}</option>)}</select>}
            <select className={`fl ${f.tier !== "Todos" ? "on" : ""}`} aria-label="Tier" value={f.tier === "Todos" ? "" : f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}><option value="" disabled hidden>Tier</option><option value="Todos">Todos</option>{opts.tiers.map((t) => <option key={t} value={t}>{TIER_TXT[t] ?? t}</option>)}</select>
            <select className={`fl ${f.fuente !== "Todas" ? "on" : ""}`} aria-label="Fuente" value={f.fuente === "Todas" ? "" : f.fuente} onChange={(e) => setF({ ...f, fuente: e.target.value })}><option value="" disabled hidden>Fuente</option><option value="Todas">Todas</option>{opts.fuentes.map((x) => <option key={x}>{x}</option>)}</select>
            {hayFiltros && <button className="link" onClick={() => setF({ ...FILTROS_VACIOS, closer: d?.closer_fijo ?? "Todos" })}>Limpiar</button>}
          </span>}
        </div>
      </header>
      {versionNueva && (
        <div className="aviso-version">
          Hay una versión nueva del dashboard.
          <button className="primary" onClick={() => location.reload()}>Recargar</button>
        </div>
      )}
      {showPw && <ChangePassword onDone={() => setShowPw(false)} />}
      <main className="contenido">
        {err && <p className="error">Error: {err}</p>}
        {d && !permitidas.includes(tab) ? <div className="vacio">Sin acceso a esta sección.</div>
          : tab === "centro" ? <CentroComercial isOwner={esOwner} reloadKey={reloadKey} />
          : tab === "diario" ? <ControlDiario reloadKey={reloadKey} alCargar={() => setReloadKey((k) => k + 1)} />
          : tab === "ads" && esOwner ? <Ads from={from} to={to} reloadKey={reloadKey} o={oferta} />
          : tab === "funnel" && esOwner ? <Funnel from={from} to={to} reloadKey={reloadKey} />
          : tab === "organico" && esOwner ? <Organico from={from} to={to} reloadKey={reloadKey} />
          : !props ? <div className="vacio">Cargando datos…</div>
          : tab === "resumen" ? <Resumen {...props} o={oferta} reloadKey={reloadKey} actualizar={refresh} actualizando={refreshing} foto={ultimaAct} />
          : tab === "oferta" && esOwner ? <Oferta {...props} o={oferta} />
          : tab === "equipo" ? <Equipo {...props} reloadKey={reloadKey} irASeguimientos={(c) => { setF({ ...f, closer: c }); setTab("seguimientos"); }} />
          : tab === "seguimientos" ? <Seguimientos d={props.d} f={props.f} setCloser={(c) => setF({ ...f, closer: c })} />
          : tab === "metas" ? <Metas {...props} />
          : tab === "cobranza" ? <Cobranza {...props} />
          : null}
      </main>
      </div>
    </div>
    </PaletaContext.Provider>
    </TierContext.Provider>
  );
}

// Avisa cuando se publicó una versión nueva y la pestaña sigue con la vieja (14-11: Luca seguía viendo el diseño anterior).
// Compara el bundle cargado con el que sirve hoy index.html; en desarrollo no hay bundle y no hace nada.
function useVersionNueva() {
  const [nueva, setNueva] = useState(false);
  useEffect(() => {
    const actual = document.querySelector<HTMLScriptElement>('script[src*="/assets/index-"]')?.getAttribute("src");
    if (!actual) return;
    const revisar = () =>
      fetch("/", { cache: "no-store" }).then((r) => r.text()).then((html) => {
        const m = html.match(/\/assets\/index-[\w-]+\.js/);
        if (m && !actual.endsWith(m[0])) setNueva(true);
      }).catch(() => {});
    const id = setInterval(revisar, 5 * 60_000);
    const alVolver = () => document.visibilityState === "visible" && revisar();
    document.addEventListener("visibilitychange", alVolver);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", alVolver); };
  }, []);
  return nueva;
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 10) return setMsg("Mínimo 10 caracteres.");
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) setMsg(error.message);
    else { setMsg("Contraseña actualizada."); setTimeout(onDone, 1200); }
  };
  return (
    <form className="card pw" onSubmit={save}>
      <label>Nueva contraseña<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <button className="primary">Guardar</button>
      {msg && <span className="muted">{msg}</span>}
    </form>
  );
}

// 29-12-2026 (Agustín): página para que cada closer conecte su Fathom sin entrar al dashboard. Se abre con su enlace personal (/#fathom=…).
import { useEffect, useState } from "react";
import { fathom } from "../lib/fathom";

interface Info { persona: string; usado: boolean; vencido: boolean }
const Ext = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;
const AJUSTES = "https://fathom.video/customize";

export function ConectarFathom({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [clave, setClave] = useState("");
  const [privado, setPrivado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listo, setListo] = useState<{ recientes: { grabaciones: number; leads: number } | null } | null>(null);
  useEffect(() => {
    let vivo = true;
    fathom<Info>({ accion: "info", token }).then(({ data, error }) => { if (vivo) { setInfo(data); setErr(error); } });
    return () => { vivo = false; };
  }, [token]);
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const { data, error } = await fathom<{ recientes: { grabaciones: number; leads: number } | null }>({ accion: "conectar", token, api_key: clave.trim() });
    setBusy(false); setErr(error);
    if (!error) { setClave(""); setListo({ recientes: data?.recientes ?? null }); }
  };
  if (!info) return <div className="center"><p className={err ? "error" : "muted"}>{err ?? "Cargando…"}</p></div>;
  if (listo) return (
    <div className="center"><div className="card fc"><h1>Listo, {info.persona}</h1>
      <p>Tu Fathom quedó conectado. Desde ahora, cada llamada de venta que grabes aparece sola en el dashboard y se carga en GHL cuando Fathom termina de procesarla.</p>
      {listo.recientes && (listo.recientes.grabaciones
        ? <p>Encontré {listo.recientes.grabaciones} {listo.recientes.grabaciones === 1 ? "grabación" : "grabaciones"} de los últimos 14 días, {listo.recientes.leads} con leads.</p>
        : <p className="error">Tu cuenta no tiene ninguna grabación de los últimos 14 días. Si tuviste llamadas, Fathom no las está grabando: revisa que conectaste el calendario donde te llegan y que elegiste «All Meetings».</p>)}
      <p>En tu próxima llamada, deja entrar a «Fathom Notetaker» cuando pida acceso y avísale al lead que la llamada se graba.</p></div></div>
  );
  if (info.usado || info.vencido) return <div className="center"><div className="card fc"><h1>{info.usado ? "Este enlace ya se usó" : "Este enlace venció"}</h1><p>Si necesitas conectar Fathom otra vez, pídele un enlace nuevo a Agustín.</p></div></div>;
  return (
    <div className="center fc-pag">
      <form className="card fc" onSubmit={enviar}>
        <h1>{info.persona}, conecta tu Fathom</h1>
        <p className="muted">Se hace una sola vez, desde la computadora. El plan gratis alcanza.</p>
        <ol>
          <li><b>Crea tu cuenta.</b> Entra a <Ext href="https://fathom.video">fathom.video</Ext> con el mismo correo de Google donde te llegan las llamadas de venta, y dale permiso para ver tu calendario.</li>
          <li><b>Que grabe solo.</b> En <Ext href={AJUSTES}>Settings</Ext>, en la primera opción (auto-capture), elige <b>All Meetings</b>.</li>
          <li><b>Que no le mande nada al lead.</b> En la opción de al lado (auto-share with attendees), elige <b>Nothing</b>.</li>
          <li><b>Copia tu clave.</b> En <Ext href={`${AJUSTES}#api-access-header`}>API Access</Ext>, genera una API key y cópiala.</li>
        </ol>
        <label className="fc-check"><input type="checkbox" checked={privado} onChange={(e) => setPrivado(e.target.checked)} required /> Ya puse «Nothing»: el lead no recibe la grabación ni el resumen</label>
        <label>Pega tu clave aquí<input type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} required /></label>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary" disabled={busy || !privado || !clave.trim()}>{busy ? "Conectando…" : "Conectar"}</button>
        <p className="nota">La clave se usa una vez y no se guarda. El equipo ve solo las llamadas con leads. De cualquier otra reunión se guarda únicamente la fecha y la duración.</p>
      </form>
    </div>
  );
}

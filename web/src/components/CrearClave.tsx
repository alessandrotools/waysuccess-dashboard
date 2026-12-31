// 31-12-2026 (Agustín): página del enlace personal (/#clave=…) donde cada closer elige su contraseña y entra al dashboard.
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { llamar } from "../lib/fathom";
import { Logo } from "./Logo";

export function CrearClave({ token }: { token: string }) {
  const [info, setInfo] = useState<{ nombre: string; email: string } | null>(null);
  const [clave, setClave] = useState("");
  const [otra, setOtra] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let vivo = true;
    llamar<{ nombre: string; email: string }>("crear-clave", { accion: "info", token }).then(({ data, error }) => { if (vivo) { setInfo(data); setErr(error); } });
    return () => { vivo = false; };
  }, [token]);
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clave.length < 10) return setErr("Usa 10 caracteres o más.");
    if (clave !== otra) return setErr("Las dos contraseñas no son iguales.");
    setBusy(true); setErr(null);
    const { data, error } = await llamar<{ email: string }>("crear-clave", { accion: "guardar", token, clave });
    if (error || !data) { setBusy(false); return setErr(error); }
    await supabase.auth.signInWithPassword({ email: data.email, password: clave });
    location.replace("/?tab=diario"); // si el ingreso falla, ahí aparece la pantalla de entrar
  };
  if (!info) return <div className="center"><p className={err ? "error" : "muted"}>{err ?? "Cargando…"}</p></div>;
  return (
    <div className="center">
      <form className="card login" onSubmit={guardar}>
        <div className="brand"><Logo /></div>
        <p>{info.nombre}, crea tu contraseña para entrar al dashboard.</p>
        <label>Tu correo<input type="email" autoComplete="username" value={info.email} readOnly /></label>
        <label>Contraseña (10 caracteres o más)<input type="password" autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} required /></label>
        <label>Repítela<input type="password" autoComplete="new-password" value={otra} onChange={(e) => setOtra(e.target.value)} required /></label>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar y entrar"}</button>
      </form>
    </div>
  );
}

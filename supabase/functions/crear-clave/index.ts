// 31-12-2026 (Agustín): alta de un closer en el dashboard sin que nadie más conozca su contraseña.
// 1) {accion:"invitar", email, nombre, token_hash}, solo desde la base (x-sync-key): crea el usuario SIN contraseña, con rol closer,
//    y guarda su invitación (7 días, un solo uso). Recibe el hash: el token del enlace no se guarda en ningún lado.
// 2) {accion:"info"|"guardar", token, clave}: la página del enlace personal (/#clave=…), donde la persona elige su contraseña.
// No manda correos ni mensajes. A un dueño nunca se le crea enlace desde acá.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: CORS });
const VIEJO = "Este enlace ya se usó o venció. Pídele uno nuevo a Agustín.";

async function sha(t: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function invitar(b: Record<string, unknown>) {
  const email = String(b.email ?? "").trim().toLowerCase(), nombre = String(b.nombre ?? "").trim(), hash = String(b.token_hash ?? "");
  if (!/^\S+@\S+\.\S+$/.test(email) || !nombre || !/^[a-f0-9]{64}$/.test(hash)) return json({ error: "faltan datos" }, 400);
  const { data: equipo } = await sb.from("comercial_team").select("name").eq("name", nombre).eq("role", "closer").maybeSingle();
  if (!equipo) return json({ error: "ese closer no está en el equipo" }, 400);
  const { data: ya, error: e0 } = await sb.from("dashboard_members").select("user_id, role").eq("email", email).maybeSingle();
  if (e0) return json({ error: e0.message }, 500);
  if (ya && ya.role !== "closer") return json({ error: "ese correo ya tiene otro rol" }, 400);
  let id = ya?.user_id as string | undefined;
  if (!id) {
    const { data, error } = await sb.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) return json({ error: error?.message ?? "no se creó" }, 500);
    id = data.user.id;
    const { error: e1 } = await sb.from("dashboard_members").insert({ user_id: id, email, role: "closer", closer_name: nombre, display_name: nombre, vista_total: false });
    if (e1) { await sb.auth.admin.deleteUser(id); return json({ error: e1.message }, 500); }
  }
  const { error: e2 } = await sb.from("dashboard_invitaciones").upsert({ user_id: id, token_hash: hash, vence_at: new Date(Date.now() + 7 * 864e5).toISOString(), usado_at: null });
  return e2 ? json({ error: e2.message }, 500) : json({ ok: true, creado: !ya, email });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const b = await req.json().catch(() => ({}));
  if (b.accion === "invitar") {
    const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
    return ok ? await invitar(b) : json({ error: "sin permiso" }, 403);
  }
  if (typeof b.token !== "string" || !/^[a-f0-9]{64}$/.test(b.token)) return json({ error: VIEJO }, 400);
  const hash = await sha(b.token), ahora = new Date().toISOString();
  const vigente = () => sb.from("dashboard_invitaciones").select("user_id").eq("token_hash", hash).is("usado_at", null).gt("vence_at", ahora).maybeSingle();
  if (b.accion === "info") {
    const { data: i } = await vigente();
    if (!i) return json({ error: VIEJO }, 400);
    const { data: m } = await sb.from("dashboard_members").select("display_name, email").eq("user_id", i.user_id).maybeSingle();
    return m ? json({ nombre: m.display_name, email: m.email }) : json({ error: VIEJO }, 400);
  }
  if (b.accion === "guardar") {
    const clave = String(b.clave ?? "");
    if (clave.length < 10 || clave.length > 72) return json({ error: "La contraseña tiene que tener entre 10 y 72 caracteres." }, 400);
    // Se marca usado ANTES de guardar: dos envíos a la vez no pueden usar el mismo enlace.
    const { data: i } = await sb.from("dashboard_invitaciones").update({ usado_at: ahora }).eq("token_hash", hash).is("usado_at", null).gt("vence_at", ahora).select("user_id").maybeSingle();
    if (!i) return json({ error: VIEJO }, 400);
    const { data: m } = await sb.from("dashboard_members").select("email, role").eq("user_id", i.user_id).maybeSingle();
    const { error } = m?.role === "closer" ? await sb.auth.admin.updateUserById(i.user_id, { password: clave }) : { error: new Error("rol") };
    if (error) {
      await sb.from("dashboard_invitaciones").update({ usado_at: null }).eq("token_hash", hash);
      return json({ error: "No se pudo guardar. Prueba con otra contraseña." }, 400);
    }
    return json({ ok: true, email: m!.email });
  }
  return json({ error: "acción desconocida" }, 400);
});

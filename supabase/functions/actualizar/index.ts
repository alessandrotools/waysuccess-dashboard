// Botón «Actualizar» del dashboard. Arranca sync-meta y sync-ghl directo, sin la cola de pg_net
// (ahí esperaba a que terminaran otros procesos, hasta 60 s). Responde enseguida; el avance se lee con refresh_estado().
// Entra solo quien inició sesión y está en dashboard_members (lo valida refresh_arrancar).
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: CORS });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return json({ error: "sin sesión" }, 401);
  const { data: a, error } = await sb.rpc("refresh_arrancar", { p_user: u.user.id });
  if (error) return json({ error: error.message }, 500);
  if (!a) return json({ error: "sin permiso" }, 403);
  if (a.nuevo) {
    const llamar = (fn: string, body: unknown) =>
      fetch(`${URL_}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", "x-sync-key": a.clave }, body: JSON.stringify(body) })
        .then(async (r) => { if (!r.ok) console.error(fn, r.status, (await r.text()).slice(0, 200)); else await r.body?.cancel(); })
        .catch((e) => console.error(fn, String(e)));
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime.waitUntil(Promise.all([llamar("sync-meta", a.meta), llamar("sync-ghl", { days_back: 14 })]));
  }
  return json({ inicio: a.inicio });
});

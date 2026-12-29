-- 29-12-2026 (Agustín): todos los closers graban con Fathom y las llamadas se ven en el dashboard (Comercial → Grabaciones).
-- Reusa fathom_calls y fathom_webhooks (11-11). No escribe en GHL, no usa IA y no manda mensajes. Es aditivo: no cambia nada existente.

-- 1) Un enlace personal por closer para conectar su Fathom sin entrar al dashboard. Sirve una sola vez y vence a los 14 días.
create table if not exists public.fathom_conexiones (
  persona text primary key,
  token text not null unique,
  vence_at timestamptz not null,
  usado_at timestamptz,
  conectado_at timestamptz,
  webhook_id text,
  updated_at timestamptz not null default now()
);
alter table public.fathom_conexiones enable row level security; -- sin políticas: solo las RPC de abajo y la función
revoke all on public.fathom_conexiones from anon, authenticated;

-- 2) La cita de GHL a la que corresponde cada grabación
alter table public.fathom_calls add column if not exists cita_id text;
create index if not exists fathom_calls_cita on public.fathom_calls (cita_id);
create index if not exists fathom_calls_inicio on public.fathom_calls (inicio desc);

-- 3) Ubicar al lead: primero por el email del invitado; si no, por la única cita de ese closer a esa hora.
create or replace function public.fathom_ubicar(p_persona text, p_inicio timestamptz, p_emails text[])
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_contacto text; v_cita text; v_n int;
begin
  select a.id, a.contact_id into v_cita, v_contacto
  from ghl_contacts c join ghl_appointments a on a.contact_id = c.id
  where c.email_norm = any (p_emails) and not a.deleted and a.start_time between p_inicio - interval '3 hours' and p_inicio + interval '3 hours'
  order by (a.status in ('cancelled', 'invalid')), abs(extract(epoch from a.start_time - p_inicio)) limit 1;
  if v_contacto is null then
    select c.id into v_contacto from ghl_contacts c where c.email_norm = any (p_emails) order by c.date_added desc limit 1;
  end if;
  if v_contacto is null then
    select count(distinct a.contact_id), min(a.id), min(a.contact_id) into v_n, v_cita, v_contacto
    from ghl_appointments a left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
    where coalesce(t.name, u.nombre) = p_persona and not a.deleted and a.status not in ('cancelled', 'invalid')
      and a.start_time between p_inicio - interval '20 minutes' and p_inicio + interval '20 minutes';
    if v_n <> 1 then v_cita := null; v_contacto := null; end if;
  end if;
  return jsonb_build_object('contact_id', v_contacto, 'cita_id', v_cita, 'nombre', (select nullif(full_name, '') from ghl_contacts where id = v_contacto));
end $$;
revoke all on function public.fathom_ubicar(text, timestamptz, text[]) from public, anon, authenticated;
grant execute on function public.fathom_ubicar(text, timestamptz, text[]) to service_role;

-- 4) Crear o renovar el enlace de un closer (solo quien tiene vista total)
create or replace function public.com_fathom_enlace(p_persona text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not vista_total() then raise exception 'sin permiso'; end if;
  if not exists (select 1 from comercial_team where name = p_persona and role = 'closer') then raise exception 'Ese closer no está en el equipo'; end if;
  insert into fathom_conexiones (persona, token, vence_at) values (p_persona, v, now() + interval '14 days')
  on conflict (persona) do update set token = excluded.token, vence_at = excluded.vence_at, usado_at = null, updated_at = now();
  return v;
end $$;

-- 5) Lista de grabaciones + cobertura por closer. Quien tiene vista total ve todo; cada closer, lo suyo.
create or replace function public.com_grabaciones(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_todo boolean := vista_total(); v_yo text := my_closer(); r jsonb;
begin
  if not v_todo and v_yo is null then return null; end if;
  with gr as (
    select f.id, f.persona, f.titulo, f.share_url, f.inicio, f.contact_id, f.cita_id, f.estado, f.transcript is not null texto,
      round(extract(epoch from f.fin - f.inicio) / 60) minutos, coalesce(nullif(c.full_name, ''), f.lead_nombre) nombre
    from fathom_calls f left join ghl_contacts c on c.id = f.contact_id
    where f.persona <> 'Prueba' and (v_todo or f.persona = v_yo) and (f.inicio at time zone dash_tz())::date between p_from and p_to
  ), ci as (
    select k.id, k.contact_id, k.inicio, coalesce(g.vino = 'asistio', k.asistio, false) vino, coalesce(t.name, u.nombre, dash_closer(k.closer)) closer, coalesce(nullif(c.full_name, ''), '—') nombre,
      exists (select 1 from fathom_calls f where f.cita_id = k.id) or g.grabacion is not null grabada
    from com_calls_snap k left join ghl_appointments a on a.id = k.id left join comercial_team t on t.ghl_user_id = a.assigned_user_id
      left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id left join com_llamada_carga g on g.cita_id = k.id left join ghl_contacts c on c.id = k.contact_id
    where k.fecha_llamada between p_from and p_to and k.status not in ('cancelled', 'invalid') and k.inicio < now()
  ), eq as (
    select t.name persona from comercial_team t
    where t.role = 'closer' and (v_todo or t.name = v_yo)
      and (exists (select 1 from fathom_conexiones x where x.persona = t.name) or exists (select 1 from ci where ci.closer = t.name))
  )
  select jsonb_build_object('todo', v_todo,
    'grabaciones', coalesce((select jsonb_agg(to_jsonb(gr) order by inicio desc) from gr), '[]'),
    'faltan', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', nombre, 'inicio', inicio, 'closer', closer) order by inicio desc) from ci where vino and not grabada and (v_todo or closer = v_yo)), '[]'),
    'closers', coalesce((select jsonb_agg(jsonb_build_object('persona', eq.persona, 'conectado', x.conectado_at,
        'token', case when v_todo and x.usado_at is null and x.vence_at > now() then x.token end,
        'ultima', (select max(inicio) from fathom_calls f where f.persona = eq.persona),
        'asistidas', (select count(*) from ci where ci.closer = eq.persona and vino), 'grabadas', (select count(*) from ci where ci.closer = eq.persona and vino and grabada)) order by eq.persona)
      from eq left join fathom_conexiones x on x.persona = eq.persona), '[]')) into r;
  return r;
end $$;

-- 6) La transcripción se pide aparte, al abrir una llamada
create or replace function public.com_grabacion_texto(p_id text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('resumen', f.resumen, 'transcript', f.transcript) from fathom_calls f where f.id = p_id and (vista_total() or f.persona = my_closer());
$$;

revoke all on function public.com_fathom_enlace(text), public.com_grabaciones(date, date), public.com_grabacion_texto(text) from public, anon;
grant execute on function public.com_fathom_enlace(text), public.com_grabaciones(date, date), public.com_grabacion_texto(text) to authenticated;

-- 01-01-2027 (Agustín): pantalla «En vivo» de Comercial. Una foto por minuto (en_vivo_foto) para todos: el cálculo cuesta 1 a 4 s y no se repite por persona.
-- Asistencia: sale tal cual de control_diario_core, la misma cuenta que el resto de Comercial.
-- Contacto: desde que entra la agenda calificada hasta el primer movimiento POSTERIOR a una etapa de contacto (es_contacto). La etapa en la que nace no cuenta.
create or replace function public.contacto_agendas(p_desde timestamptz)
returns table (id text, contact_id text, nombre text, closer text, entro timestamptz, llamada timestamptz, etapa text, contactado timestamptz, minutos numeric, estado text, nacio_en_intento boolean)
language sql stable security definer set search_path to 'public' as $$
with cal as materialized (select appt_id from calificadas_que_cuentan()),
c as (
  select a.id, a.contact_id, coalesce(nullif(k.full_name, ''), k.email_norm, 'Sin nombre') nombre, coalesce(t.name, u.nombre, 'Sin closer') closer, a.start_time llamada,
    greatest(a.date_added, o.created_at) entro, o.id opp, o.stage_id, o.stage_name, o.status ost,
    a.status in ('cancelled', 'invalid') or a.id in (select v.id from v_citas_canceladas_etapa v) cancelada
  from ghl_appointments a join cal on cal.appt_id = a.id join ghl_contacts k on k.id = a.contact_id
  left join lateral (select * from ghl_opportunities g where g.contact_id = a.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' order by g.created_at desc limit 1) o on true
  left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
  where a.date_added >= p_desde and not a.deleted
), m as (
  select c.*, (select min(e.at) from ghl_opportunity_events e where e.opp_id = c.opp and e.kind = 'stage' and e.at > c.entro + interval '1 minute' and es_contacto(e.stage_id, e.to_val)) contactado,
    (select e.stage_id from ghl_opportunity_events e where e.opp_id = c.opp and e.kind = 'created' order by e.id limit 1) nacio
  from c
)
select id, contact_id, nombre, closer, entro, llamada, stage_name, contactado, round(extract(epoch from contactado - entro) / 60, 1),
  case when contactado is not null then 'contactado' when cancelada then 'cancelada'
       when opp is not null and (ost <> 'open' or coalesce((select rol from ghl_etapas x where x.stage_id = m.stage_id), '') not in ('entrada', 'intento')) then 'sin_registro'
       when llamada <= now() then 'llamada_pasada' else 'esperando' end,
  coalesce(nacio = '5414ec3b-5628-4704-bdfb-c10de37c4fa6', false)
from m
$$;

create table if not exists public.en_vivo_foto (id int primary key check (id = 1), at timestamptz not null, j jsonb not null);
alter table public.en_vivo_foto enable row level security;
revoke all on public.en_vivo_foto from anon, authenticated;

create or replace function public.refresh_en_vivo() returns void language plpgsql security definer set search_path to 'public' as $$
declare hoy date := (clock_timestamp() at time zone dash_tz())::date; c jsonb;
begin
  if not pg_try_advisory_xact_lock(10127) then return; end if; -- ya hay una en curso
  c := control_diario_core(hoy);
  insert into en_vivo_foto (id, at, j) values (1, clock_timestamp(), jsonb_build_object(
    'dia', hoy, 'llamadas', c -> 'llamadas',
    'tramos', (select coalesce(jsonb_agg(t), '[]') from jsonb_array_elements(c -> 'tramos') t where t ->> 'tramo' in ('dia', 'sem')),
    'contacto', (select coalesce(jsonb_agg(to_jsonb(x) order by x.entro), '[]') from contacto_agendas(now() - interval '21 days') x),
    'proximas', (select coalesce(jsonb_agg(to_jsonb(y) order by y.inicio), '[]') from (
      select a.id, a.contact_id, coalesce(nullif(k.full_name, ''), k.email_norm) nombre, a.start_time inicio, coalesce(t.name, u.nombre, 'Sin closer') closer,
        exists (select 1 from ghl_opportunities g join ghl_etapas e on e.stage_id = g.stage_id where g.contact_id = a.contact_id and g.status = 'open' and e.rol = 'confirmada') confirmada
      from ghl_appointments a join ghl_contacts k on k.id = a.contact_id
      left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
      where not a.deleted and a.status not in ('cancelled', 'invalid') and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'])
        and a.id not in (select id from v_citas_canceladas_etapa) and a.start_time > now() and (a.start_time at time zone dash_tz())::date <= hoy + 1
        and is_10k_plus(k.custom_fields) and not ecommerce_bajo_50k(k.custom_fields, a.date_added)) y)))
  on conflict (id) do update set at = excluded.at, j = excluded.j;
end $$;

-- Lo que ve cada rol: quien dirige, todo; el closer, lo suyo; la setter, los contactos (igual que control_periodo)
create or replace function public.control_en_vivo(p_recalcular boolean default false) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare total boolean := vista_total(); c text := my_closer(); s boolean := es_setter(); f en_vivo_foto; ct jsonb; hoy date; v ghl_vivo_estado;
begin
  if not total and c is null and not s then return null; end if;
  if total then c := null; end if;
  if p_recalcular then perform refresh_en_vivo(); end if; -- al cargar una llamada no se espera al minuto siguiente
  select * into f from en_vivo_foto where id = 1;
  select * into v from ghl_vivo_estado where id = 1;
  hoy := (f.j ->> 'dia')::date;
  select coalesce(jsonb_agg(x), '[]') into ct from jsonb_array_elements(f.j -> 'contacto') x where c is null or x ->> 'closer' = c;
  return jsonb_build_object(
    'rol', case when total then 'manager' when c is not null then 'closer' else 'setter' end, 'ahora', clock_timestamp(), 'foto', f.at, 'dia', hoy,
    'lectura', jsonb_build_object('at', v.at, 'ok', v.ok, 'error', v.detail ->> 'error', 'etapas_nuevas', v.detail -> 'etapas_nuevas'),
    'llamadas', case when total or c is not null then (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(f.j -> 'llamadas') x where c is null or x ->> 'closer' = c) else '[]'::jsonb end,
    'proximas', case when total or c is not null then (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(f.j -> 'proximas') x where c is null or x ->> 'closer' = c) else '[]'::jsonb end,
    'tramos', case when total then f.j -> 'tramos' when c is not null then (select coalesce(jsonb_agg(x || '{"clave":"Total"}'), '[]') from jsonb_array_elements(f.j -> 'tramos') x where x ->> 'clave' = c) else '[]'::jsonb end,
    'esperando', (select coalesce(jsonb_agg(x order by x ->> 'entro'), '[]') from jsonb_array_elements(ct) x where x ->> 'estado' = 'esperando' and (x ->> 'llamada')::timestamptz > now()),
    'contacto', (select jsonb_object_agg(k, j) from (
      select d.k, jsonb_build_object('n', count(x), 'mediana', round((percentile_cont(0.5) within group (order by (x ->> 'minutos')::numeric))::numeric, 1)) j
      from (values ('hoy', hoy), ('sem', hoy - 6)) d(k, desde)
      left join jsonb_array_elements(ct) x on x ->> 'estado' = 'contactado' and ((x ->> 'contactado')::timestamptz at time zone dash_tz())::date between d.desde and hoy
      group by d.k) z));
end $$;
revoke all on function public.contacto_agendas(timestamptz), public.refresh_en_vivo(), public.control_en_vivo(boolean) from public, anon, authenticated;
grant execute on function public.control_en_vivo(boolean) to authenticated, service_role;
grant execute on function public.contacto_agendas(timestamptz), public.refresh_en_vivo() to service_role;

-- Si la primera lectura falla también queda registrado (sin hora de lectura buena)
alter table public.ghl_vivo_estado alter column at drop not null;

-- Cada minuto: lectura de GHL y, 8 segundos después, la foto con lo recién leído
select cron.schedule('ghl-vivo', '* * * * *', $$select private.call_fn('ghl-vivo', '{}'::jsonb)$$);
select cron.schedule('en-vivo-foto', '* * * * *', $$select pg_sleep(8); select public.refresh_en_vivo()$$);

-- Volver atrás: select cron.unschedule('ghl-vivo'), cron.unschedule('en-vivo-foto'); drop trigger a_freno_lectura_vieja on public.ghl_opportunities;
-- y ejecutar las definiciones guardadas en private.respaldo_en_vivo_20270101 (nombre, def).

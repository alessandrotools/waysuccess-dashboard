-- 28-12-2026 (Agustín): las agendas BRUTAS siguen la misma regla que las calificadas. Si una persona vuelve a agendar, suma solo si
-- pasaron 14 días o más desde la última que contó Y la hizo el cliente (no el equipo a mano). Reemplaza "cada cita nueva cuenta" (23-12).
-- Quién agendó: GHL no da el autor; una cita hecha por el cliente trae appointmentMeta.defaultFormDetails, una manual no.
-- Mientras no se sepa el origen (o si es anterior al cambio de CRM del 21-10), la reagenda suma; el cron lo revisa cada hora y corrige.
-- VUELTA ATRÁS: 2026-12-28_brutas_14_dias_ROLLBACK.sql

create table if not exists public.citas_origen (appt_id text primary key, por_cliente boolean not null, visto_at timestamptz not null default now());
alter table public.citas_origen enable row level security;
revoke all on public.citas_origen from anon, authenticated;

-- Una sola pasada: qué citas cuentan como agenda y cuáles, además, como calificada.
create or replace function public.agendas_que_cuentan()
 returns table(appt_id text, calif boolean, vuelve boolean)
 language plpgsql stable security definer set search_path to ''
as $$
declare r record; v_p text := null; ult timestamptz; ult_c timestamptz; c boolean;
begin
  for r in
    select a.id, a.date_added, public.dash_persona(k.email_norm, k.phone_norm, k.id) p, coalesce(o.por_cliente, true) cliente,
           coalesce(public.is_10k_plus(k.custom_fields) and not public.ecommerce_bajo_50k(k.custom_fields, a.date_added), false) ok
    from public.ghl_appointments a join public.ghl_contacts k on k.id = a.contact_id
    left join public.citas_origen o on o.appt_id = a.id
    where not a.deleted
      and not (exists (select 1 from public.ghl_appointments b where b.contact_id = a.contact_id and not b.deleted and b.date_added < a.date_added)
               and exists (select 1 from public.ghl_opportunities q where q.contact_id = a.contact_id and q.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and q.stage_name = '2da Llamada Agenda'))
    order by 3, 2, 1
  loop
    if v_p is distinct from r.p then v_p := r.p; ult := null; ult_c := null; end if;
    c := r.ok and (ult_c is null or (r.cliente and r.date_added - ult_c >= interval '14 days'));
    if c or ult is null or (r.cliente and r.date_added - ult >= interval '14 days') then
      appt_id := r.id; calif := c; vuelve := coalesce(r.date_added - ult >= interval '14 days', false);
      ult := r.date_added; if c then ult_c := r.date_added; end if;
      return next;
    end if;
  end loop;
end $$;
revoke all on function public.agendas_que_cuentan() from public, anon, authenticated;
grant execute on function public.agendas_que_cuentan() to service_role;

create or replace function public.calificadas_que_cuentan()
 returns table(appt_id text) language sql stable security definer set search_path to ''
as $$ select q.appt_id from public.agendas_que_cuentan() q where q.calif $$;

do $do$
declare d text; n text;
begin
  d := pg_get_viewdef('public.v_funnel_events'::regclass, true);
  n := replace(d, ' WITH ap AS (', ' WITH cu AS MATERIALIZED ( SELECT z.appt_id, z.calif, z.vuelve FROM agendas_que_cuentan() z), ap AS (');
  n := regexp_replace(n, 'SELECT q\.appt_id\s+FROM calificadas_que_cuentan\(\) q\(appt_id\)', 'SELECT cu.appt_id FROM cu WHERE cu.calif');
  n := regexp_replace(n, '(''agenda''::text AS kind,.*?FROM nuevas n)(\s+UNION ALL)', '\1 WHERE n.appt_id IN (SELECT cu.appt_id FROM cu)\2');
  n := replace(n, 'n.tiene_previa AS reagenda', '(n.appt_id IN (SELECT cu.appt_id FROM cu WHERE cu.vuelve)) AS reagenda');
  if n !~ 'cu\.calif\)' or n !~ 'WHERE n\.appt_id IN \(SELECT cu\.appt_id FROM cu\)' or n ~ 'calificadas_que_cuentan' then raise exception 'v_funnel_events: no coincide'; end if;
  execute 'create or replace view public.v_funnel_events as ' || n;

  d := pg_get_functiondef('public.agendas_brutas(date,date)'::regprocedure);
  n := replace(d, 'and not (q.tiene_previa and q.es_2da)', 'and q.appt_id in (select x.appt_id from public.agendas_que_cuentan() x)');
  if n = d then raise exception 'agendas_brutas: no coincide'; end if;
  execute n;

  -- La marca "Reagenda" = volvió tras 14 días o más (por persona, aunque haya usado otro contacto).
  for d in select pg_get_functiondef(p.oid) from pg_proc p where p.proname in ('agendas_brutas', 'agendas_calificadas_base') loop
    n := regexp_replace(d, '\n(\s+)q\.tiene_previa,', E'\n\\1q.appt_id in (select x.appt_id from public.agendas_que_cuentan() x where x.vuelve),');
    if n = d then raise exception 'marca Reagenda: no coincide'; end if;
    execute n;
  end loop;
end $do$;

-- Cada hora: guarda el origen de las reagendas ya consultadas y pide a GHL (solo lectura) las que falten.
create or replace function private.revisar_origen_citas() returns integer
 language plpgsql security definer set search_path to ''
as $$
declare v_ops jsonb; v_n integer;
begin
  insert into public.citas_origen (appt_id, por_cliente)
  select distinct on (e->>'id') e->>'id', case when e ? 'appointmentMeta' then (e->'appointmentMeta') ? 'defaultFormDetails' else true end
  from (select detail->>'body' b from public.sync_runs
        where source = 'ghl-write' and ok and finished_at > now() - interval '1 day' and detail->>'path' ~ '^/contacts/[A-Za-z0-9]+/appointments$') s
  cross join lateral jsonb_array_elements(case when s.b is json then s.b::jsonb->'events' else '[]'::jsonb end) e
  where e ? 'id'
  on conflict (appt_id) do nothing;

  select jsonb_agg(jsonb_build_object('method', 'GET', 'path', '/contacts/' || t.contact_id || '/appointments')), count(*) into v_ops, v_n
  from (select distinct a.contact_id from public.agendas_que_cuentan() q join public.ghl_appointments a on a.id = q.appt_id
        where q.vuelve and a.date_added > '2026-10-21' and not exists (select 1 from public.citas_origen o where o.appt_id = q.appt_id) limit 25) t;
  if v_n > 0 then perform private.call_fn('ghl-write', jsonb_build_object('ops', v_ops)); end if;
  return v_n;
end $$;
revoke all on function private.revisar_origen_citas() from public, anon, authenticated;
select cron.schedule('origen-citas', '17 * * * *', 'select private.revisar_origen_citas()');

-- 02-01-2027 (Agustín): el pipeline se ordena solo. Decide la base; mueve la edge fn `orden-pipeline` (cron cada minuto), que revisa en GHL antes de escribir.
-- - no_califica: la última cita la invalidó el 02 (no cumple los requisitos) y sigue en «Nueva Oportunidad» -> «No Califica».
-- - cancelada: la última cita está cancelada hace 1 h o más, sin otra, y sigue antes de la llamada -> «Canceladas» («No Califica» si gana menos de $10k).
-- - reagenda: el LEAD volvió a agendar después de quedar en una etapa vieja -> «Nueva Oportunidad», para que Laura lo contacte y se mida el tiempo.
--   Desde P3, P5 y 2da Llamada solo si pasaron 14 días (antes es el seguimiento del closer). Reserva y Cerrado no se tocan nunca.
-- - Nadie pasa solo a «Intento de Triaje» ni a «Llamada Confirmada»: eso lo mueve Laura y es lo que mide la contactabilidad.
create table if not exists public.orden_pipeline_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(), opp_id text not null, contact_id text, nombre text,
  motivo text not null, de text, a text, appt_id text, ok boolean not null, detalle text);
alter table public.orden_pipeline_log enable row level security;
revoke all on public.orden_pipeline_log from anon, authenticated;
create index if not exists orden_pipeline_log_opp on public.orden_pipeline_log (opp_id, at desc);

create or replace function public.orden_pipeline_candidatos(p_todo boolean default false, p_limite integer default 60)
returns table (opp_id text, contact_id text, nombre text, motivo text, de_id text, de text, a_id text, a text, appt_id text)
language sql stable security definer set search_path to 'public' as $f$
with o as (
  select g.*, e.rol, k.tags, k.custom_fields cfk from ghl_opportunities g join ghl_etapas e on e.stage_id = g.stage_id join ghl_contacts k on k.id = g.contact_id
  where g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and g.status = 'open' and g.stage_name not in ('Reserva', 'Cerrado - Contrato')
), u as (
  select o.*, c.id cita, c.status cst, c.start_time ini, c.date_added agendo,
    exists (select 1 from ghl_appointments v where v.contact_id = o.contact_id and not v.deleted and v.status not in ('cancelled', 'invalid') and v.start_time > now()) viva
  from o join lateral (select * from ghl_appointments a where a.contact_id = o.contact_id and not a.deleted
    and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ']) order by a.date_added desc limit 1) c on true
), d as (
  select u.*, case
    when rol = 'entrada' and cst in ('invalid', 'cancelled') and not viva and 'lead_nocualifica_vsl' = any (coalesce(tags, '{}')) then 'no_califica'
    when rol in ('entrada', 'intento', 'triaje', 'confirmada') and cst = 'cancelled' and not viva then case when is_10k_plus(cfk) then 'cancelada' else 'no_califica' end
    when rol = 'otra' and cst = 'confirmed' and ini > now() and agendo > last_stage_change_at and (p_todo or agendo > now() - interval '3 days')
      and (stage_name !~ '^(P3|P5|2da)' or agendo - last_stage_change_at >= interval '14 days') then 'reagenda' end motivo
  from u
)
select d.id, d.contact_id, d.name, d.motivo, d.stage_id, d.stage_name, t.stage_id, t.nombre, d.cita
from d join ghl_etapas t on t.pipeline_id = d.pipeline_id and t.stage_id = case d.motivo
  when 'no_califica' then '491091ec-726d-41cf-9b57-37f9ba8dbbaf' when 'cancelada' then '34d84cc2-1d35-4345-a31f-7534c453e7e2' when 'reagenda' then 'ec4d462e-1cef-4e90-8e92-2283351a34aa' end
where d.motivo is not null
  and not exists (select 1 from orden_pipeline_log l where l.opp_id = d.id and l.appt_id = d.cita and l.motivo = d.motivo and (l.ok or l.detalle like 'no:%') )
  and (select count(*) from orden_pipeline_log l where l.opp_id = d.id and not l.ok and l.at > now() - interval '1 day') < 3
order by d.motivo = 'no_califica', d.created_at desc limit p_limite
$f$;
revoke all on function public.orden_pipeline_candidatos(boolean, integer) from public, anon, authenticated;
grant execute on function public.orden_pipeline_candidatos(boolean, integer) to service_role;

-- Oportunidades viejas con llamada cercana: ghl-vivo solo lee las 200 más nuevas, así que estas se releen una por una.
create or replace function public.orden_pipeline_releer() returns table (opp_id text)
language sql stable security definer set search_path to 'public' as $f$
  select o.id from ghl_opportunities o
  where o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and o.status = 'open'
    and o.contact_id in (select a.contact_id from ghl_appointments a where not a.deleted and a.calendar_id = '7SNm0NGnthgEIWCbOf05' and a.status not in ('cancelled', 'invalid')
                         and a.start_time between now() - interval '36 hours' and now() + interval '15 days')
    and o.id not in (select n.id from ghl_opportunities n where n.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' order by n.created_at desc limit 190)
  limit 15
$f$;
revoke all on function public.orden_pipeline_releer() from public, anon, authenticated;
grant execute on function public.orden_pipeline_releer() to service_role;

select cron.schedule('orden-pipeline', '* * * * *', $$select pg_sleep(20); select private.call_fn('orden-pipeline', '{"limite":60}'::jsonb)$$);
-- Apagar: select cron.unschedule('orden-pipeline');

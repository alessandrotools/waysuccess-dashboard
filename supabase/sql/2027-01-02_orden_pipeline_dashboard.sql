-- 02-01-2027 (Agustín): el dashboard acompaña al pipeline nuevo.
-- 1) «Canceladas» cancela la ÚLTIMA cita que tenía la persona al moverla (antes buscaba «Cancelada» y nunca encontraba nada).
--    No cancela si asistió o si no se presentó (planilla, campo ¿Asistió? o paso por No Show / P1 / P3 / P5 / 2da / Reserva / Cerrado).
-- 2) «No Califica» cuenta como asistencia solo si el closer la movió desde una etapa trabajada; desde «Nueva Oportunidad» no.
create or replace view public.v_citas_canceladas_etapa as
with marcas as (
  select o.id opp_id, o.contact_id, e.at, o.stage_name in ('Cancelada', 'Canceladas') sigue, coalesce(o.cf ->> 'Vp3rYUo47OzLrgxol7yP' = 'Si', false) asistio
  from ghl_opportunity_events e join ghl_opportunities o on o.id = e.opp_id
  where o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and e.kind = 'stage' and e.to_val in ('Cancelada', 'Canceladas')
), ultima as (
  select distinct on (m.opp_id, m.at) a.id, a.contact_id, a.calendar_id, a.status, a.start_time, m.opp_id, m.at, m.sigue, m.asistio
  from marcas m join ghl_appointments a on a.contact_id = m.contact_id and a.date_added <= m.at
  where not a.deleted and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'])
  order by m.opp_id, m.at, a.date_added desc
)
select distinct u.id from ultima u
where u.status = 'confirmed' and not u.asistio
  and (u.sigue or exists (select 1 from ghl_appointments b where b.contact_id = u.contact_id and b.calendar_id = u.calendar_id and not b.deleted
                          and b.status not in ('cancelled', 'invalid') and b.date_added > u.at))
  and not exists (select 1 from sheet_calls s where s.contact_id = u.contact_id and s.call_date = (u.start_time at time zone dash_tz())::date and s.estado_llamada in ('Asistió', 'No show'))
  and not exists (select 1 from ghl_opportunity_events x where x.opp_id = u.opp_id and x.kind = 'stage' and x.at >= u.start_time - interval '30 minutes' and x.at < u.at
                  and x.to_val ~ '(P1|P3|P5|2da|Reserva|Cerrado|No Show)');

do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public.com_evidencia_pipeline()'::regprocedure);
  n := replace(d, $a$where e.kind = 'stage' and (e.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or e.to_val = 'No Califica')$a$,
                  $b$where e.kind = 'stage' and (e.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or (e.to_val = 'No Califica' and coalesce(e.from_val, '') not in ('', 'Nueva Oportunidad', 'Triaje')))$b$);
  if n = d then raise exception 'com_evidencia_pipeline: eventos'; end if; d := n;
  n := replace(d, $a$from o where o.stage_name ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or o.stage_name = 'No Califica'$a$,
                  $b$from o where o.stage_name ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or (o.stage_name = 'No Califica' and exists (select 1 from ghl_opportunity_events q
                      where q.opp_id = o.id and q.kind = 'stage' and q.to_val = 'No Califica' and coalesce(q.from_val, '') not in ('', 'Nueva Oportunidad', 'Triaje')))$b$);
  if n = d then raise exception 'com_evidencia_pipeline: etapa actual'; end if;
  execute n;

  d := pg_get_functiondef('public.control_diario_core(date,text,integer)'::regprocedure);
  n := replace(d, $a$No Show|Llamada Confirmada|Agenda Contactada)' or es_contacto(e.stage_id, e.to_val))$a$,
                  $b$No Show|Llamada Confirmada|Agenda Contactada)' or es_contacto(e.stage_id, e.to_val)
    or (e.to_val = 'No Califica' and coalesce(e.from_val, '') not in ('', 'Nueva Oportunidad', 'Triaje')))$b$);
  if n = d then raise exception 'control_diario_core: ev'; end if; d := n;
  n := replace(d, $a$ev.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)') ev_vino$a$, $b$ev.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da|No Califica)') ev_vino$b$);
  if n = d then raise exception 'control_diario_core: ev_vino'; end if; d := n;
  n := replace(d, $a$coalesce(etapa, '') !~ '^P1'$a$, $b$coalesce(etapa, '') !~ '^(P1|No Califica)'$b$);
  if n = d then raise exception 'control_diario_core: sin_fecha'; end if;
  execute n;
end $m$;

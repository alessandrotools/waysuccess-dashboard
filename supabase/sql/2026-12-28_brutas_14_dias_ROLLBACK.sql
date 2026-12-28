-- Vuelve a contar cada cita nueva como agenda bruta (las calificadas siguen con los 14 días). Vista y lista probadas el 28-12 en una transacción cancelada (volvió a 434).
select cron.unschedule('origen-citas');
do $do$
declare d text; n text;
begin
  d := pg_get_viewdef('public.v_funnel_events'::regclass, true);
  n := regexp_replace(d, '(''agenda''::text AS kind,.*?FROM nuevas n)\s+WHERE.*?(\s+UNION ALL)', '\1\2');
  if n = d then raise exception 'v_funnel_events: no coincide'; end if;
  execute 'create or replace view public.v_funnel_events as ' || n;
  d := pg_get_functiondef('public.agendas_brutas(date,date)'::regprocedure);
  n := replace(d, 'and q.appt_id in (select x.appt_id from public.agendas_que_cuentan() x)', 'and not (q.tiene_previa and q.es_2da)');
  if n = d then raise exception 'agendas_brutas: no coincide'; end if;
  execute n;
end $do$;
create or replace function public.calificadas_que_cuentan()
 returns table(appt_id text)
 language plpgsql stable security definer set search_path to ''
as $$
declare r record; v_p text := null; v_ult timestamptz;
begin
  for r in
    select a.id, a.date_added, public.dash_persona(c.email_norm, c.phone_norm, c.id) p
    from public.ghl_appointments a join public.ghl_contacts c on c.id = a.contact_id
    where not a.deleted
      and public.is_10k_plus(c.custom_fields) and not public.ecommerce_bajo_50k(c.custom_fields, a.date_added)
      and not (exists (select 1 from public.ghl_appointments b where b.contact_id = a.contact_id and not b.deleted and b.date_added < a.date_added)
               and exists (select 1 from public.ghl_opportunities o where o.contact_id = a.contact_id and o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and o.stage_name = '2da Llamada Agenda'))
    order by 3, 2, 1
  loop
    if v_p is distinct from r.p or r.date_added - v_ult >= interval '14 days' then
      v_p := r.p; v_ult := r.date_added; appt_id := r.id; return next;
    end if;
  end loop;
end $$;

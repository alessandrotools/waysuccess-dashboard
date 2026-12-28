-- 28-12-2026 (Agustín): una reagenda suma como agenda CALIFICADA solo si pasaron 14 días o más desde la última que contó
-- para esa persona. Reemplaza, solo para calificadas, la regla del 23-12 ("cada cita nueva cuenta").
-- "Agendas" (brutas) NO cambia: sigue contando cada cita nueva. En la lista de brutas la reagenda cercana queda con su motivo.
-- Persona = email, o teléfono si no hay email (dash_persona). La cadena corre sobre TODAS las calificadas, no solo las del período.
-- VUELTA ATRÁS: 2026-12-28_reagenda_14_dias_ROLLBACK.sql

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
revoke all on function public.calificadas_que_cuentan() from public, anon, authenticated;
grant execute on function public.calificadas_que_cuentan() to service_role;

-- Aplica la regla sobre las definiciones vivas (reemplazo exacto; si algo no coincide una sola vez, falla y no cambia nada).
do $do$
declare d text; n text; par text[];
begin
  -- 1) v_funnel_events (KPIs, metas, tabla por anuncio, reportes)
  d := pg_get_viewdef('public.v_funnel_events'::regclass, true);
  n := replace(d, 'NOT ecommerce_bajo_50k(c.custom_fields, a.date_added) AS calif,',
                  'NOT ecommerce_bajo_50k(c.custom_fields, a.date_added) AND (a.id IN ( SELECT q.appt_id FROM calificadas_que_cuentan() q)) AS calif,');
  if n = d then raise exception 'v_funnel_events: no coincide'; end if;
  execute 'create or replace view public.v_funnel_events as ' || n;

  -- 2) lista de agendas calificadas (y con ella reporte_ads_ventana)
  d := pg_get_functiondef('public.agendas_calificadas_base(date,date)'::regprocedure);
  n := replace(d, 'and not (q.tiene_previa and q.es_2da)',
                  'and q.appt_id in (select x.appt_id from public.calificadas_que_cuentan() x) -- 28-12: reagenda suma solo desde los 14 días');
  if n = d then raise exception 'agendas_calificadas_base: no coincide'; end if;
  execute n;

  -- 3) lista de brutas: la reagenda cercana sigue apareciendo, con su motivo
  d := pg_get_functiondef('public.agendas_brutas(date,date)'::regprocedure);
  n := replace(d, '           else ''Calificada''', '           when q.appt_id not in (select x.appt_id from public.calificadas_que_cuentan() x) then ''Reagenda de menos de 2 semanas (no suma)''
           else ''Calificada''');
  if n = d then raise exception 'agendas_brutas: no coincide'; end if;
  execute n;
end $do$;

-- 4) Reporte de fin de día: "descalificada" se contaba como agendas − calificadas; ahora se cuenta de verdad,
--    para que una reagenda cercana no figure como descalificada.
create or replace function public._rep_descalificadas(p_from date, p_to date)
 returns bigint language sql stable set search_path to ''
as $$
  select count(distinct e.event_key)
  from public.v_funnel_events e
  join public.v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid
  join public.ghl_appointments a on a.id = e.event_key
  join public.ghl_contacts c on c.id = e.contact_id
  where e.kind = 'agenda' and e.d between p_from and p_to
    and not (public.is_10k_plus(c.custom_fields) and not public.ecommerce_bajo_50k(c.custom_fields, a.date_added))
$$;
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.reporte_fin_de_dia_core(date,text)'::regprocedure);
  n := replace(replace(d, 'dia.ag - dia.cal - dia.jes', 'public._rep_descalificadas(p_day, p_day)'),
                          'sem.ag - sem.cal - sem.jes', 'public._rep_descalificadas(w_start, p_day)');
  if n = d then raise exception 'reporte_fin_de_dia_core: no coincide'; end if;
  execute n;
end $do$;

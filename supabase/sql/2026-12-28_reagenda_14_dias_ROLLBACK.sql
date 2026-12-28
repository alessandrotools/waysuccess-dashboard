-- Vuelve a la regla del 23-12: cada cita nueva calificada cuenta.
do $do$
declare d text;
begin
  d := pg_get_viewdef('public.v_funnel_events'::regclass, true);
  d := regexp_replace(d, '\s+AND \(a\.id IN \( SELECT q\.appt_id\s+FROM calificadas_que_cuentan\(\) q\(appt_id\)\)\)', '');
  execute 'create or replace view public.v_funnel_events as ' || d;
  d := pg_get_functiondef('public.agendas_calificadas_base(date,date)'::regprocedure);
  execute replace(d, 'and q.appt_id in (select x.appt_id from public.calificadas_que_cuentan() x) -- 28-12: reagenda suma solo desde los 14 días', 'and not (q.tiene_previa and q.es_2da)');
  d := pg_get_functiondef('public.agendas_brutas(date,date)'::regprocedure);
  execute replace(d, 'when q.appt_id not in (select x.appt_id from public.calificadas_que_cuentan() x) then ''Reagenda de menos de 2 semanas (no suma)''', '');
end $do$;
-- _rep_descalificadas puede quedar: da el mismo número que antes con la regla vieja.

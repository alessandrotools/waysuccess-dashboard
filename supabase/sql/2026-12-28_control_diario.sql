-- 28-12-2026 (Agustín): control comercial DIARIO, llamada por llamada y por closer. Pestaña "Control diario" (solo vista_total).
-- Se calcula EN VIVO (no usa las fotos com_*_snap). Día = hora de Chile (dash_tz). Solo DFY y JessiK, todas las fuentes.
-- La asistencia se decide POR LLAMADA (evidencia entre esa llamada y la siguiente), no por la etapa actual de la persona.

-- Usuarios de GHL que no están en comercial_team. NO se cargan ahí porque llamada-auto toma de esa tabla a quién procesarle
-- llamadas y escribiría en GHL. Deducidos el 28-12 cruzando sus citas con la planilla de closers (Carlos 14 de 14, Carmenza 13 de 13,
-- Diana 7 de 7, Natalia 3 de 3).
create table if not exists public.closer_usuarios_ghl (ghl_user_id text primary key, nombre text not null, nota text);
alter table public.closer_usuarios_ghl enable row level security;
revoke all on public.closer_usuarios_ghl from anon, authenticated;
insert into public.closer_usuarios_ghl values
  ('dKsemMqeHIOxVAChxiJg', 'Carlos', 'deducido 28-12 por planilla'), ('wipy7VMEUeRtKU5b6prf', 'Carmenza', 'deducido 28-12 por planilla'),
  ('S0qL6SWWplrC9RzTuDuR', 'Diana', 'deducido 28-12 por planilla'), ('4u64JXBtQ4QOZEBQSKaO', 'Natalia', 'deducido 28-12 por planilla')
on conflict (ghl_user_id) do nothing;

create or replace function public.control_diario(p_dia date)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
with cx as materialized (select id from v_citas_canceladas_etapa),
citas as materialized (
  select a.id, a.contact_id, a.start_time ini, a.date_added creada, a.status, a.assigned_user_id,
         (a.start_time at time zone dash_tz())::date dia, (a.date_added at time zone dash_tz())::date dia_creada,
         c.full_name, c.custom_fields cf, coalesce(c.email_norm, '') em,
         dash_persona(c.email_norm, c.phone_norm, c.id) p,
         a.status in ('cancelled', 'invalid') or a.id in (select id from cx) cancelada
  from ghl_appointments a join ghl_contacts c on c.id = a.contact_id
  where not a.deleted and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'])
    and (a.start_time >= (p_dia - 45)::timestamp at time zone dash_tz() or a.date_added >= (p_dia - 14)::timestamp at time zone dash_tz())
    and is_10k_plus(c.custom_fields) and not ecommerce_bajo_50k(c.custom_fields, a.date_added)
),
seq as materialized (
  select q.*, lead(q.ini) over w sig, lead(q.creada) over w sig_creada,
         q.ini = max(q.ini) filter (where q.ini <= now()) over (partition by q.p) ultima
  from citas q where not q.cancelada window w as (partition by q.p order by q.ini)
),
per as materialized (select distinct p, contact_id from citas),
ops as materialized (
  select distinct on (per.p) per.p, g.id, g.stage_name etapa, g.status, g.cf, g.last_stage_change_at, coalesce(g.monetary_value, 0) valor
  from per join ghl_opportunities g on g.contact_id = per.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh'
  order by per.p, g.created_at desc
),
ev as materialized (
  select per.p, e.at, e.to_val from per
  join ghl_opportunities g on g.contact_id = per.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh'
  join ghl_opportunity_events e on e.opp_id = g.id and e.kind = 'stage'
),
hoja as materialized (
  select per.p, s.call_date, s.estado_llamada, s.oferta_hecha, s.objeciones
  from per join sheet_calls s on s.contact_id = per.contact_id where s.call_date >= p_dia - 45
),
base as (
  select s.*, o.id opp_id, o.etapa, o.status ost, o.cf ocf, o.valor, h.estado_llamada h_est, h.oferta_hecha h_of, h.objeciones h_obj,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini - interval '30 minutes' and (s.sig is null or ev.at < s.sig - interval '30 minutes')
              and ev.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)') ev_vino,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini - interval '30 minutes' and (s.sig is null or ev.at < s.sig - interval '30 minutes')
              and ev.to_val ~ '(P3|P5|Reserva|Cerrado)') ev_of,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini and (s.sig is null or ev.at < s.sig) and ev.to_val = 'No Show') ev_no,
    s.ultima and coalesce(o.last_stage_change_at >= s.ini - interval '30 minutes', false) campo_vale
  from seq s left join ops o on o.p = s.p
  left join lateral (select * from hoja h where h.p = s.p and h.call_date = s.dia
                     order by (h.estado_llamada = 'Asistió') desc nulls last, (h.estado_llamada is not null) desc limit 1) h on true
),
res as (
  select b.*, case
      when ini > now() then 'por_venir'
      when status = 'showed' or ev_vino or h_est = 'Asistió' or (campo_vale and ocf ->> 'Vp3rYUo47OzLrgxol7yP' = 'Si') then 'asistio'
      when status = 'noshow' or ev_no or h_est = 'No show' then 'no_vino'
      when h_est in ('Reagendó', 'Canceló') or sig_creada <= ini or (sig at time zone dash_tz())::date = dia then 'reprogramada'
      when ini > now() - interval '1 hour' then 'en_curso'
      else 'sin_resultado' end resultado
  from base b
),
ll as materialized (
  select r.*,
    case when resultado <> 'asistio' then null
         when ev_of or coalesce(h_of, false) or (campo_vale and ocf ->> 'H3JJfIUflRDFxE0vnllM' = 'Si') then true
         when h_est = 'Asistió' or (campo_vale and ocf ->> 'H3JJfIUflRDFxE0vnllM' = 'No') then false end oferta,
    resultado = 'asistio' and ultima and ost = 'won' cerro,
    coalesce(t.name, u.nombre, 'Sin closer') closer,
    case when ocf ->> '50leQ4Rh4kKu08aQOcRQ' ilike 'DFY%' then 'DFY' when ocf ->> '50leQ4Rh4kKu08aQOcRQ' ilike 'JessiK%' then 'JessiK'
         when is_jessik(cf) then 'JessiK' else 'DFY' end producto,
    (select min(x.ini) from seq x where x.p = r.p and x.ini > now()) proxima,
    case when ost = 'open' then nullif(ocf ->> 'cZQznvJEZOmObwid7Lgs', '')::date end seguimiento,
    coalesce((select string_agg(v, ', ') from unnest(h_obj) v), ocf ->> 'Jd2qCnJz54LxGP5HPlCS', ocf ->> 'I1YDC7yUCv8z7eTWJQIl', ocf ->> 'Tps3Qa5SUKABPs5Nks3f') objecion
  from res r left join comercial_team t on t.ghl_user_id = r.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = r.assigned_user_id
),
ll2 as materialized (
  select ll.*, resultado = 'asistio' and ultima and not cerro and coalesce(ost, 'open') = 'open' and coalesce(etapa, '') !~ '^P1'
         and proxima is null and (seguimiento is null or seguimiento < (now() at time zone dash_tz())::date) sin_fecha
  from ll
),
agg as (
  select g.tramo, g.clave,
    count(*) filter (where resultado in ('asistio', 'no_vino', 'sin_resultado')) citas,
    count(*) filter (where resultado = 'asistio') asistio, count(*) filter (where resultado = 'no_vino') no_vino,
    count(*) filter (where resultado = 'sin_resultado') sin_resultado, count(*) filter (where resultado in ('por_venir', 'en_curso')) por_venir,
    count(*) filter (where oferta) oferta, count(*) filter (where resultado = 'asistio' and oferta is null) oferta_sin_dato,
    count(*) filter (where cerro) cierres, count(*) filter (where sin_fecha) sin_fecha
  from ll2 cross join lateral (values ('dia', closer, dia = p_dia), ('dia', 'Total', dia = p_dia), ('sem', closer, dia between p_dia - 6 and p_dia),
        ('sem', 'Total', dia between p_dia - 6 and p_dia), ('serie', dia::text, dia between p_dia - 13 and p_dia)) g(tramo, clave, ok)
  where g.ok group by 1, 2
),
nuevas as (
  select n.*, coalesce(t.name, u.nombre, 'Sin closer') closer, v.minutos, v.setter,
    (select min(ev.at) from ev where ev.p = n.p and ev.at >= n.creada - interval '5 minutes' and ev.to_val in ('Llamada Confirmada', 'Agenda Contactada')) movida
  from citas n left join v_setter_velocidad v on v.cita_id = n.id
  left join comercial_team t on t.ghl_user_id = n.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = n.assigned_user_id
  where n.dia_creada = p_dia and n.id in (select appt_id from calificadas_que_cuentan())
)
select case when vista_total() then jsonb_build_object(
  'dia', p_dia, 'ahora', now(),
  'sync_ghl', (select max(started_at) from sync_runs where source = 'ghl' and ok), 'sync_hoja', (select max(started_at) from sync_runs where source = 'sheet' and ok),
  'tramos', (select coalesce(jsonb_agg(to_jsonb(agg)), '[]') from agg),
  'llamadas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'inicio', ini, 'closer', closer,
      'producto', producto, 'ingresos', income_answer(cf), 'resultado', resultado, 'oferta', oferta, 'cerro', cerro, 'objecion', objecion, 'etapa', etapa,
      'proxima', proxima, 'seguimiento', seguimiento, 'sin_fecha', sin_fecha) order by ini), '[]') from ll2 where dia = p_dia),
  'pendientes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'inicio', ini, 'closer', closer,
      'producto', producto, 'ingresos', income_answer(cf), 'etapa', etapa, 'falta', case when resultado = 'sin_resultado' then 'Resultado' else 'Próxima fecha' end) order by ini desc), '[]')
      from ll2 where dia between p_dia - 13 and p_dia and (resultado = 'sin_resultado' or sin_fecha)),
  'agendas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'creada', creada, 'llamada', ini, 'closer', closer,
      'producto', case when is_jessik(cf) then 'JessiK' else 'DFY' end, 'ingresos', income_answer(cf), 'cancelada', cancelada, 'minutos', minutos, 'setter', setter, 'confirmada', movida) order by creada), '[]') from nuevas),
  'canceladas', (select count(*) from citas where cancelada and dia = p_dia),
  'ventas', (select jsonb_build_object('n', count(*), 'vendido', coalesce(sum(valor), 0), 'cobrado', coalesce(sum(cobrado), 0)) from com_opps_snap where status = 'won' and fecha_cierre = p_dia)
) end
$function$;
revoke all on function public.control_diario(date) from public, anon;
grant execute on function public.control_diario(date) to authenticated, service_role;

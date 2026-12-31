-- 31-12-2026 (Agustín): Comercial se filtra por día, semana o mes, como las demás pestañas.
-- control_diario_core: con p_dias > 0, el tramo «dia», las canceladas y las ventas pasan a ser de todo el período. Con p_dias = 0 da lo mismo que antes.
-- control_periodo(p_from, p_to): lo que usa la pantalla. control_diario(p_dia) queda igual (la usa Inicio).
-- Volver atrás: recrear control_diario_core desde 2026-12-28_control_diario.sql y siguientes, y drop function control_periodo(date, date).
CREATE OR REPLACE FUNCTION public.control_diario_core(p_dia date, p_closer text DEFAULT NULL::text, p_dias integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with cx as materialized (select id from v_citas_canceladas_etapa),
citas as materialized (
  select a.id, a.contact_id, a.start_time ini, a.date_added creada, a.status, a.assigned_user_id,
         (a.start_time at time zone dash_tz())::date dia, (a.date_added at time zone dash_tz())::date dia_creada,
         c.full_name, c.custom_fields cf, coalesce(c.email_norm, '') em,
         dash_persona(c.email_norm, c.phone_norm, c.id) p,
         a.status in ('cancelled', 'invalid') or a.id in (select id from cx) cancelada
  from ghl_appointments a join ghl_contacts c on c.id = a.contact_id
  where not a.deleted and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'])
    and (a.start_time >= (p_dia - greatest(45, p_dias))::timestamp at time zone dash_tz() or a.date_added >= (p_dia - greatest(14, p_dias))::timestamp at time zone dash_tz())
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
  join ghl_opportunity_events e on e.opp_id = g.id and e.kind = 'stage' and e.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da|No Show|Llamada Confirmada|Agenda Contactada)'
),
hoja as materialized (
  select per.p, s.call_date, s.estado_llamada, s.oferta_hecha, s.objeciones
  from per join sheet_calls s on s.contact_id = per.contact_id where s.call_date >= p_dia - greatest(45, p_dias)
),
cal as materialized (select appt_id from calificadas_que_cuentan()),
base as materialized (
  select s.*, o.id opp_id, o.etapa, o.status ost, o.cf ocf, o.valor, h.estado_llamada h_est, h.oferta_hecha h_of, h.objeciones h_obj,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini - interval '30 minutes' and (s.sig is null or ev.at < s.sig - interval '30 minutes')
              and ev.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)') ev_vino,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini - interval '30 minutes' and (s.sig is null or ev.at < s.sig - interval '30 minutes')
              and ev.to_val ~ '(P3|P5|Reserva|Cerrado)') ev_of,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini and (s.sig is null or ev.at < s.sig) and ev.to_val = 'No Show') ev_no,
    s.ultima and coalesce(o.last_stage_change_at >= s.ini - interval '30 minutes', false) campo_vale,
    k.vino k_vino, k.oferta k_of, k.minuto_precio, k.pidio_pago, k.objecion k_obj, k.frase, k.proxima k_px, k.cobrado k_cobrado, k.grabacion, k.updated_at k_at
  from seq s left join ops o on o.p = s.p left join com_llamada_carga k on k.cita_id = s.id
  left join lateral (select * from hoja h where h.p = s.p and h.call_date = s.dia
                     order by (h.estado_llamada = 'Asistió') desc nulls last, (h.estado_llamada is not null) desc limit 1) h on true
),
res as (
  select b.*, case
      when k_vino is not null then k_vino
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
    case when resultado <> 'asistio' then null when k_of is not null then k_of
         when ev_of or coalesce(h_of, false) or (campo_vale and ocf ->> 'H3JJfIUflRDFxE0vnllM' = 'Si') then true
         when h_est = 'Asistió' or (campo_vale and ocf ->> 'H3JJfIUflRDFxE0vnllM' = 'No') then false end oferta,
    resultado = 'asistio' and ultima and ost = 'won' cerro,
    coalesce(t.name, u.nombre, 'Sin closer') closer,
    case when ocf ->> '50leQ4Rh4kKu08aQOcRQ' ilike 'DFY%' then 'DFY' when ocf ->> '50leQ4Rh4kKu08aQOcRQ' ilike 'JessiK%' then 'JessiK'
         when is_jessik(cf) then 'JessiK' else 'DFY' end producto,
    (select min(x.ini) from seq x where x.p = r.p and x.ini > now()) proxima,
    coalesce(k_px, case when ost = 'open' then nullif(ocf ->> 'cZQznvJEZOmObwid7Lgs', '')::date end) seguimiento,
    coalesce(k_obj, (select string_agg(v, ', ') from unnest(h_obj) v), ocf ->> 'Jd2qCnJz54LxGP5HPlCS', ocf ->> 'I1YDC7yUCv8z7eTWJQIl', ocf ->> 'Tps3Qa5SUKABPs5Nks3f') objecion
  from res r left join comercial_team t on t.ghl_user_id = r.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = r.assigned_user_id
),
ll2 as materialized (
  select ll.*, resultado = 'asistio' and ultima and not cerro and coalesce(ost, 'open') = 'open' and coalesce(etapa, '') !~ '^P1'
         and proxima is null and (seguimiento is null or seguimiento < (now() at time zone dash_tz())::date) sin_fecha
  from ll where p_closer is null or closer = p_closer
),
agg as (
  select g.tramo, g.clave,
    count(*) filter (where resultado in ('asistio', 'no_vino', 'sin_resultado')) citas,
    count(*) filter (where resultado = 'asistio') asistio, count(*) filter (where resultado = 'no_vino') no_vino,
    count(*) filter (where resultado = 'sin_resultado') sin_resultado, count(*) filter (where resultado in ('por_venir', 'en_curso')) por_venir,
    count(*) filter (where oferta) oferta, count(*) filter (where resultado = 'asistio' and oferta is null) oferta_sin_dato,
    count(*) filter (where cerro) cierres, count(*) filter (where sin_fecha) sin_fecha,
    count(*) filter (where resultado = 'asistio' and pidio_pago) pidio_pago, count(*) filter (where resultado = 'asistio' and pidio_pago is null) pago_sin_dato
  from ll2 cross join lateral (values ('dia', closer, dia between p_dia - p_dias and p_dia), ('dia', 'Total', dia between p_dia - p_dias and p_dia), ('sem', closer, dia between p_dia - 6 and p_dia),
        ('sem', 'Total', dia between p_dia - 6 and p_dia), ('serie', dia::text, dia between p_dia - 13 and p_dia),
        ('sem_ant', closer, dia between p_dia - 13 and p_dia - 7), ('sem_ant', 'Total', dia between p_dia - 13 and p_dia - 7),
        ('mes', closer, producto = 'DFY' and dia between date_trunc('month', p_dia)::date and p_dia), ('mes', 'Total', producto = 'DFY' and dia between date_trunc('month', p_dia)::date and p_dia)) g(tramo, clave, ok)
  where g.ok group by 1, 2
),
nuevas as (
  select * from (select n.*, coalesce(t.name, u.nombre, 'Sin closer') closer, coalesce(g.minutos, v.minutos) minutos, v.setter, g.confirmo, g.decide, g.nota,
    (select min(ev.at) from ev where ev.p = n.p and ev.at >= n.creada - interval '5 minutes' and ev.to_val in ('Llamada Confirmada', 'Agenda Contactada')) movida
  from citas n left join v_setter_velocidad v on v.cita_id = n.id left join com_agenda_carga g on g.cita_id = n.id
  left join comercial_team t on t.ghl_user_id = n.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = n.assigned_user_id
  where n.dia_creada between p_dia - p_dias and p_dia and n.id in (select appt_id from cal)) z
  where p_closer is null or closer = p_closer
)
select jsonb_build_object(
  'dia', p_dia, 'ahora', now(),
  'sync_ghl', (select max(started_at) from sync_runs where source = 'ghl' and ok), 'sync_hoja', (select max(started_at) from sync_runs where source = 'sheet' and ok),
  'tramos', (select coalesce(jsonb_agg(to_jsonb(agg)), '[]') from agg),
  'llamadas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'inicio', ini, 'closer', closer,
      'producto', producto, 'ingresos', income_answer(cf), 'resultado', resultado, 'oferta', oferta, 'cerro', cerro, 'objecion', objecion, 'etapa', etapa,
      'proxima', proxima, 'seguimiento', seguimiento, 'sin_fecha', sin_fecha, 'minuto_precio', minuto_precio, 'pidio_pago', pidio_pago, 'frase', frase, 'cobrado', k_cobrado, 'grabacion', grabacion, 'cargada', k_at, 'vino_cargado', k_vino, 'oferta_cargada', k_of, 'objecion_cargada', k_obj, 'proxima_cargada', k_px) order by ini), '[]') from ll2 where dia between p_dia - p_dias and p_dia),
  'pendientes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'inicio', ini, 'closer', closer,
      'producto', producto, 'ingresos', income_answer(cf), 'etapa', etapa, 'falta', case when resultado = 'sin_resultado' then 'Resultado' else 'Próxima fecha' end) order by ini desc), '[]')
      from ll2 where dia between p_dia - 13 and p_dia and (resultado = 'sin_resultado' or sin_fecha)),
  'agendas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'creada', creada, 'llamada', ini, 'closer', closer,
      'producto', case when is_jessik(cf) then 'JessiK' else 'DFY' end, 'ingresos', income_answer(cf), 'cancelada', cancelada, 'minutos', minutos, 'setter', setter, 'confirmada', movida, 'confirmo', confirmo, 'decide', decide, 'nota', nota) order by creada), '[]') from nuevas),
  'canceladas', (select count(*) from citas where cancelada and dia between p_dia - p_dias and p_dia and p_closer is null),
  'ventas', (select jsonb_build_object('n', count(*), 'vendido', coalesce(sum(valor), 0), 'cobrado', coalesce(sum(cobrado), 0)) from com_opps_snap where status = 'won' and fecha_cierre between p_dia - p_dias and p_dia and (p_closer is null or closer = p_closer)),
  'ventas_mes', (select coalesce(jsonb_agg(v), '[]') from (select closer, count(*) n, coalesce(sum(valor), 0) vendido, coalesce(sum(cobrado), 0) cobrado from com_opps_snap
      where status = 'won' and producto = 'DFY' and fecha_cierre between date_trunc('month', p_dia)::date and p_dia and (p_closer is null or closer = p_closer) group by 1) v),
  'agendas_mes', (select count(*) from citas where not cancelada and not is_jessik(cf) and dia_creada between date_trunc('month', p_dia)::date and p_dia and id in (select appt_id from cal))
)
$function$;

create or replace function public.control_periodo(p_from date, p_to date)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare c text := my_closer(); n integer := least(greatest(p_to - p_from, 0), 400); j jsonb;
begin
  if vista_total() then return control_diario_core(p_to, null, n) || jsonb_build_object('rol', 'manager');
  elsif c is not null then return control_diario_core(p_to, c, n) || jsonb_build_object('rol', 'closer', 'yo', c);
  elsif es_setter() then
    j := control_diario_core(p_to, null, n);
    return jsonb_build_object('dia', j -> 'dia', 'ahora', j -> 'ahora', 'sync_ghl', j -> 'sync_ghl', 'sync_hoja', j -> 'sync_hoja', 'agendas', j -> 'agendas', 'canceladas', j -> 'canceladas',
      'tramos', '[]'::jsonb, 'llamadas', '[]'::jsonb, 'pendientes', '[]'::jsonb, 'ventas_mes', '[]'::jsonb, 'agendas_mes', 0, 'ventas', jsonb_build_object('n', 0, 'vendido', 0, 'cobrado', 0), 'rol', 'setter', 'yo', 'Laura');
  end if;
  return null;
end $function$;
revoke all on function public.control_periodo(date, date) from public, anon;
grant execute on function public.control_periodo(date, date) to authenticated, service_role;

-- ───────── «Anuncios y objeciones» también sigue el período ─────────
-- com_por_origen(p_dia, p_dias) ya existía con un tope de 44 días; se sube a 400. Volver atrás: el mismo bloque con los números al revés.
do $do$
declare s text := pg_get_functiondef('public.com_por_origen(date,integer)'::regprocedure);
begin
  if position('least(p_dias, 44)' in s) > 0 then execute replace(s, 'least(p_dias, 44)', 'least(p_dias, 400)'); end if;
end $do$;

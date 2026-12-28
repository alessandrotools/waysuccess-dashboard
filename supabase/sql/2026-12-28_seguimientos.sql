-- 28-12-2026 (Agustín): lista de seguimiento por closer. Solo lectura, solo vista_total.
-- Vivas = P5, Reserva, 2da llamada y P3 abiertas. Rescate = objeción de socio o pareja que se pasó a P1 desde octubre.
create or replace function public.com_seguimientos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; hoy date := (now() at time zone dash_tz())::date;
begin
  if not vista_total() then return null; end if;
  with h as materialized (
    select distinct on (contact_id) contact_id, call_date, dash_closer(closer) cl, array_to_string(objeciones, ', ') obj, oferta_hecha
    from sheet_calls where contact_id is not null and estado_llamada = 'Asistió' order by contact_id, call_date desc
  ), g as (
    select distinct on (l.contact_id) l.contact_id, l.objecion, l.proxima from com_llamada_carga l order by l.contact_id, l.proxima desc nulls last
  ), a as materialized (
    select x.contact_id, min(x.start_time) filter (where x.start_time > now()) futura, max(x.start_time) filter (where x.start_time <= now()) ultima,
      (array_agg(coalesce(t.name, u.nombre) order by x.start_time desc) filter (where coalesce(t.name, u.nombre) is not null))[1] cl
    from ghl_appointments x left join comercial_team t on t.ghl_user_id = x.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = x.assigned_user_id
    where not x.deleted and x.status not in ('cancelled', 'invalid') group by 1
  ), o as (
    select s.id, s.contact_id, s.nombre, s.etapa, s.producto, s.fuente, (select c.phone from ghl_contacts c where c.id = s.contact_id) telefono, coalesce(h.cl, a.cl, dash_closer(s.closer), 'Sin closer') closer,
      coalesce(g.objecion, nullif(h.obj, '')) objecion, coalesce(h.oferta_hecha, false) or coalesce(s.oferta_hecha, false) oferta,
      greatest(h.call_date, (a.ultima at time zone dash_tz())::date, s.primera_llamada) ultima, (s.last_stage_change_at at time zone dash_tz())::date movida,
      (a.futura at time zone dash_tz())::date cita, greatest(g.proxima::date, s.proximo_seguimiento::date) anotada
    from com_opps_snap s left join h on h.contact_id = s.contact_id left join g on g.contact_id = s.contact_id left join a on a.contact_id = s.contact_id
    where s.status = 'open' and (s.etapa ~ '^(P5|Reserva|2da|P3)' or (s.etapa ~ '^P1' and h.obj ~* 'socio|pareja' and h.call_date >= date '2026-10-01'))
  )
  select jsonb_build_object('hoy', hoy, 'filas', coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', nombre, 'etapa', etapa, 'producto', producto, 'fuente', fuente, 'telefono', telefono, 'closer', closer,
      'objecion', objecion, 'socio', coalesce(objecion ~* 'socio|pareja', false), 'oferta', oferta, 'ultima', ultima, 'dias', hoy - movida, 'proxima', coalesce(cita, anotada),
      'grupo', case when etapa ~ '^(P5|Reserva)' then 'p5' when etapa ~ '^2da' then 'segunda' when etapa ~ '^P3' then 'p3' else 'rescate' end)
      order by case when etapa ~ '^(P5|Reserva)' then 1 when etapa ~ '^2da' then 2 when etapa ~ '^P3' then 3 else 4 end, movida desc), '[]')) into r from o;
  return r;
end $$;
revoke all on function public.com_seguimientos() from public, anon;
grant execute on function public.com_seguimientos() to authenticated;

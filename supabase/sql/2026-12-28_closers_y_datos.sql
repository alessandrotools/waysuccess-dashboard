-- 28-12-2026 (Agustín): vista «Closers y datos» de Comercial. Solo lectura, solo vista_total.
-- Una fila por persona del período. Compara CRM, lo cargado en el dashboard y la planilla de closers, y dice qué corregir.
-- Los avisos de Whop se guardan desde el 27-11: antes de esa fecha no se controla el pago.
-- Base = com_calls_snap (la misma de Resumen y Equipo). Lo cargado en el dashboard manda sobre el CRM; la planilla solo se compara.
create or replace function public.com_closers_datos(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; hoja_hasta date := (select (max(started_at) at time zone dash_tz())::date from sync_runs where source = 'sheet' and ok);
begin
  if not vista_total() then return null; end if;
  with ci as materialized (
    select k.id, k.contact_id, k.inicio, k.fecha_llamada, k.status, k.producto, k.fuente, coalesce(k.asistio, false) asistio, coalesce(k.asistio and k.oferta_hecha, false) oferta,
           coalesce(t.name, u.nombre, dash_closer(k.closer)) cl, dash_persona(c.email_norm, c.phone_norm, k.contact_id) p, g.vino g_vino, g.oferta g_of, g.objecion g_obj, g.proxima g_px
    from com_calls_snap k left join ghl_contacts c on c.id = k.contact_id left join ghl_appointments a on a.id = k.id
      left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
      left join com_llamada_carga g on g.cita_id = k.id
    where k.fecha_llamada between p_from and p_to and k.status not in ('cancelled', 'invalid') and k.inicio < now()
  ), per as (
    select p, count(*) citas,
      (array_agg(contact_id order by asistio desc, inicio desc))[1] contact_id, (array_agg(cl order by asistio desc, inicio desc) filter (where cl is not null))[1] cl,
      (array_agg(fecha_llamada order by asistio desc, inicio desc))[1] dia, (array_agg(producto order by asistio desc, inicio desc))[1] producto,
      case when bool_or(fuente = 'Ads') then 'Ads' else max(fuente) end fuente,
      bool_or(asistio) crm_vino, bool_or(oferta) crm_of, bool_or(status = 'noshow') noshow, max(inicio) ult,
      bool_or(g_vino = 'asistio') g_vino, bool_or(g_vino = 'no_vino') g_no, bool_or(g_of) g_of, max(g_px) g_px, max(g_obj) g_obj
    from ci group by p
  ), ho as (
    select coalesce(dash_persona(c.email_norm, c.phone_norm, s.contact_id), dash_persona(s.email_norm, s.phone_norm, 'fila-' || s.row_num)) p, max(s.contact_id) contact_id, max(s.lead_name) nombre, max(s.call_date) dia,
      bool_or(s.estado_llamada = 'Asistió') vino, bool_or(s.estado_llamada = 'Asistió' and s.oferta_hecha) oferta,
      (array_agg(s.estado_llamada order by (s.estado_llamada = 'Asistió') desc nulls last, s.call_date desc))[1] estado,
      (array_agg(dash_closer(s.closer) order by (s.estado_llamada = 'Asistió') desc nulls last, s.call_date desc))[1] cl,
      (array_agg(s.asistencia_calificada order by (s.estado_llamada = 'Asistió') desc nulls last, s.call_date desc))[1] calif,
      (array_agg(array_to_string(s.objeciones, ', ') order by (s.estado_llamada = 'Asistió') desc nulls last, s.call_date desc))[1] obj
    from sheet_calls s left join ghl_contacts c on c.id = s.contact_id
    where s.call_date between p_from and p_to group by 1
  ), u as (
    select coalesce(per.p, ho.p) p, coalesce(per.contact_id, ho.contact_id) contact_id, coalesce(per.dia, ho.dia) dia, per.citas, per.producto, per.fuente, per.crm_vino, per.crm_of, per.noshow, per.ult,
      per.g_vino, per.g_no, per.g_of, per.g_px, coalesce(per.g_obj, nullif(ho.obj, '')) objecion, per.p is null solo_hoja, per.cl cl_crm, ho.cl cl_hoja, coalesce(ho.cl, per.cl, 'Sin closer') closer,
      ho.vino h_vino, ho.oferta h_of, ho.estado h_est, ho.calif, ho.nombre h_nombre
    from per left join ho on ho.p = per.p
    union all
    select ho.p, ho.contact_id, ho.dia, 0, null, null, null, null, false, null, null, null, null, null, nullif(ho.obj, ''), true, null, ho.cl, coalesce(ho.cl, 'Sin closer'), ho.vino, ho.oferta, ho.estado, ho.calif, ho.nombre
    from ho where ho.vino and not exists (select 1 from per where per.p = ho.p)
  ), f as (
    select u.*, coalesce(nullif(o.name, ''), nullif(c.full_name, ''), u.h_nombre, u.p) nombre, o.stage_name etapa, o.status ost, dash_tier(income_answer(c.custom_fields)) tier,
      o.cf ->> 'IY39CxRNwT2zrliR1m2v' nicho, o.cf ->> 'H3JJfIUflRDFxE0vnllM' campo_of, o.cf ->> 'iBsP8fpGIsG4LOu8uIuv' = 'Descalificado' descal,
      coalesce(u.g_vino, u.crm_vino, false) vino, case when u.g_vino is null and not coalesce(u.crm_vino, false) then false else coalesce(u.g_of, u.crm_of, false) end oferta,
      coalesce((select true from ghl_appointments x where x.contact_id = u.contact_id and not x.deleted and x.start_time > now() and x.status not in ('cancelled', 'invalid') limit 1), false)
        or coalesce(greatest(u.g_px, nullif(o.cf ->> 'cZQznvJEZOmObwid7Lgs', '')::date) >= (now() at time zone dash_tz())::date, false) con_fecha
    from u left join ghl_contacts c on c.id = u.contact_id
    left join lateral (select * from ghl_opportunities g where g.contact_id = u.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' order by g.created_at desc limit 1) o on true
  ), z as (
    select f.*, case when solo_hoja then 'solo_planilla' when vino then 'asistio' when g_no or noshow or h_est = 'No show' or etapa = 'No Show' then 'no_vino'
        when h_est in ('Reagendó', 'Canceló') or etapa in ('Reagenda', 'Canceladas', 'No Califica') then 'reprogramada' else 'sin_resultado' end resultado
    from f
  ), y as (
    select z.*, array_remove(array[
      case when solo_hoja then 'solo_planilla' end,
      case when resultado = 'sin_resultado' then 'sin_resultado' end,
      case when vino and g_vino is null and h_est is not null and not coalesce(h_vino, false) then 'asistio_solo_crm' end,
      case when not solo_hoja and not vino and g_no is null and h_vino then 'asistio_solo_planilla' end,
      case when vino and g_of is null and h_vino and h_of and not oferta then 'oferta_solo_planilla' end,
      case when vino and g_of is null and h_vino and not coalesce(h_of, false) and oferta then 'oferta_solo_crm' end,
      case when vino and g_of is null and not oferta and campo_of is null and not coalesce(h_vino, false) then 'oferta_vacia' end,
      case when cl_crm is not null and cl_hoja is not null and cl_crm <> cl_hoja then 'closer_distinto' end,
      case when closer = 'Sin closer' then 'sin_closer' end,
      case when vino and coalesce(ost, 'open') = 'open' and coalesce(etapa, '') !~ '^(P1|No Califica)' and not con_fecha then 'sin_fecha' end], null) problemas
    from z
  ), ve as (
    select g.id, g.contact_id, g.name nombre, g.stage_name etapa, coalesce(g.monetary_value, 0) vendido, coalesce((g.cf ->> 'cQtlWKYlLm99Xe2r6mHQ')::numeric, 0) cobrado,
      nullif(g.cf ->> 'UmC8dTOZuUAU5xkYxNLN', '')::date cierre_cargado, s.fuente, s.producto, coalesce(dash_closer(s.closer), 'Sin closer') closer, c.email_norm em,
      coalesce(nullif(g.cf ->> 'UmC8dTOZuUAU5xkYxNLN', '')::date, (g.last_status_change_at at time zone dash_tz())::date) dia
    from ghl_opportunities g left join com_opps_snap s on s.id = g.id left join ghl_contacts c on c.id = g.contact_id
    where g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and g.status = 'won' and (coalesce(c.email_norm, '') <> '' or coalesce(c.phone_norm, '') <> '')
  ), vp as (
    select ve.*, w.pagado, w.devuelto, w.disputa, w.fallidos from ve left join lateral (
      select sum((x.raw -> 'data' -> 'total' ->> 'amount')::numeric) filter (where x.raw -> 'data' ->> 'substatus' in ('succeeded', 'refunded', 'partially_refunded')) pagado,
        sum((x.raw -> 'data' -> 'refunded_amount' ->> 'amount')::numeric) devuelto, bool_or(x.raw -> 'data' ->> 'dispute_alerted_at' is not null or x.raw -> 'data' ->> 'dispute_created_at' is not null) disputa,
        count(*) filter (where x.raw -> 'data' ->> 'substatus' = 'failed') fallidos
      from org_pagos x where x.pagado_at >= ve.dia - 10 and (lower(x.raw -> 'data' ->> 'customer_email') = ve.em or lower(btrim(x.nombre)) = lower(btrim(ve.nombre)))) w on true
    where ve.dia between p_from and p_to
  )
  select jsonb_build_object('hoja_hasta', hoja_hasta,
    'personas', coalesce((select jsonb_agg(jsonb_build_object('p', p, 'contact_id', contact_id, 'nombre', nombre, 'dia', dia, 'citas', citas, 'closer', closer, 'closer_crm', cl_crm, 'closer_planilla', cl_hoja,
        'producto', producto, 'fuente', fuente, 'tier', tier, 'nicho', nicho, 'etapa', etapa, 'resultado', resultado, 'vino', vino, 'oferta', oferta, 'h_vino', h_vino, 'h_oferta', case when h_vino then coalesce(h_of, false) end,
        'descalifico', coalesce(calif = 'No' or descal, false), 'objecion', objecion, 'problemas', problemas) order by dia desc, nombre) from y), '[]'),
    'ventas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', nombre, 'dia', dia, 'closer', closer, 'producto', producto, 'fuente', fuente, 'vendido', vendido, 'cobrado', cobrado,
        'pagado', pagado, 'problemas', array_remove(array[case when cierre_cargado is null then 'sin_cierre' end, case when dia < date '2026-11-28' then null when pagado is null then case when fallidos > 0 then 'pago_rechazado' else 'sin_pago' end
          when abs(pagado - coalesce(devuelto, 0) - cobrado) > 1 then 'cobrado_distinto' end, case when devuelto > 0 then 'reembolso' end, case when disputa then 'disputa' end], null)) order by dia desc) from vp), '[]')
  ) into r;
  return r;
end $$;
revoke all on function public.com_closers_datos(date, date) from public, anon;
grant execute on function public.com_closers_datos(date, date) to authenticated;

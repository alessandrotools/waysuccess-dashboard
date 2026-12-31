-- Copia de lo aplicado en Supabase el 30-12-2026 (tres migraciones, en orden). No hace falta correrlo de nuevo.

-- ═══ tiers_y_oferta_2026_12_30 ═══
-- 30-12-2026 (Agustín): tiers por nicho + ingreso reemplazan DFY / JessiK en el dashboard. Solo piezas nuevas: nada existente cambia.
create or replace function public.nicho_grupo(n text) returns text language sql immutable set search_path to '' as $$
  select case
    when nullif(btrim(n), '') is null then null
    when n ~* 'ninguno de estos|real ?est?ate|realtor|e-?commerce|remodel|roof|techo|paint|pintura|floor|hvac|gutter|gabinete|water damage|mejoras a la casa|contratista|^\s*gc\s*$|contractor|ferreter|seguridad' then 'Otro rubro'
    when n ~* 'inmigra|profesional|contad|contab|abogad|mortgage' then 'Profesionales e inmigración'
    when n ~* 'constru|desarroll' then 'Desarrolladoras y constructoras'
    when n ~* 'coach|mentor|consultor|infoprod|academi|market' then 'Coaches y academias'
    when n ~* 'segur' then 'Seguros'
    else 'Otro rubro' end
$$;
-- T1 nicho 50k+ · T2 nicho 20–50k · T3 nicho hasta 20k · T4 otro rubro 50k+ · Fuera = otro rubro <50k · Sin nicho = no se le preguntó (antes del 21-10)
create or replace function public.tier_lead(nicho text, ingreso text) returns text language sql immutable set search_path to '' as $$
  select case
    when public.dash_tier(ingreso) is null then 'Sin dato'
    when public.nicho_grupo(nicho) is null then 'Sin dato'
    when public.nicho_grupo(nicho) = 'Otro rubro' then case when public.dash_tier(ingreso) in ('S', 'A') then 'T4' else 'Fuera' end
    when public.dash_tier(ingreso) in ('S', 'A') then 'T1'
    when public.dash_tier(ingreso) = 'B' then 'T2'
    else 'T3' end
$$;
create or replace view public.v_tier_contacto with (security_invoker = true) as
with b as (
  select c.id contact_id, public.dash_persona(c.email_norm, c.phone_norm, c.id) persona, public.income_answer(c.custom_fields) ingreso,
    coalesce(nullif(btrim((select o.cf ->> 'IY39CxRNwT2zrliR1m2v' from public.ghl_opportunities o where o.contact_id = c.id order by o.created_at desc limit 1)), ''), nullif(btrim(c.custom_fields ->> 'Zx82M03hxVfg98NtIvGD'), '')) nicho
  from public.ghl_contacts c
), p as (select persona, max(ingreso) ingreso, max(nicho) nicho from b group by 1)
select b.contact_id, b.persona, p.ingreso, p.nicho, public.nicho_grupo(p.nicho) grupo, public.tier_lead(p.nicho, p.ingreso) tier from b join p using (persona);
revoke all on public.v_tier_contacto from anon, authenticated;

create table if not exists public.metas_mes (mes date primary key, clientes int, agendas int, inversion numeric, costo_agenda numeric, asistencia numeric, oferta numeric, cierre numeric, vendido numeric);
alter table public.metas_mes enable row level security;
revoke all on public.metas_mes from anon, authenticated;
insert into public.metas_mes values ('2027-01-01', 24, 250, 30000, 120, 0.65, 0.9, 0.15, null) on conflict (mes) do nothing;

alter table public.com_llamada_carga add column if not exists plan text check (plan in ('22500', '10000', 'otro'));

create or replace function public.dash_oferta() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare todo boolean := ve_todo(); yo text := my_closer();
begin
  if not (is_member() or todo) then return null; end if;
  return jsonb_build_object(
    'tiers', coalesce((select jsonb_agg(jsonb_build_array(t.contact_id, t.persona, t.tier, t.grupo)) from v_tier_contacto t
      where t.contact_id in (select contact_id from com_calls_snap where todo or closer = yo union select contact_id from com_agendas_snap where todo or closer = yo union select contact_id from com_opps_snap where todo or closer = yo)), '[]'),
    'cargas', coalesce((select jsonb_agg(jsonb_build_object('id', k.cita_id, 'vino', k.vino, 'oferta', k.oferta, 'plan', k.plan, 'minuto', k.minuto_precio, 'pago', k.pidio_pago, 'objecion', k.objecion, 'frase', k.frase, 'proxima', k.proxima, 'cobrado', k.cobrado)) from com_llamada_carga k where todo or k.closer = yo), '[]'),
    'objeciones', coalesce((select jsonb_agg(jsonb_build_object('contact_id', s.contact_id, 'fecha', s.call_date, 'o', to_jsonb(s.objeciones))) from sheet_calls s where s.call_date >= dashboard_desde() and s.contact_id is not null and cardinality(s.objeciones) > 0 and (todo or s.closer = yo)), '[]'),
    'metas', coalesce((select jsonb_agg(to_jsonb(m)) from metas_mes m), '[]'),
    'gasto', case when vista_total() then coalesce((select jsonb_agg(jsonb_build_array(d, u)) from (select i.date d, round(sum(i.spend), 2) u from meta_insights_daily i where i.date >= dashboard_desde() group by 1) z), '[]') end);
end $$;

-- Agendas por tier de cada anuncio, conjunto o campaña (mismos eventos y misma atribución que report_core)
create or replace function public.report_tiers(p_from date, p_to date, p_level text default 'ad') returns table(entity_id text, t1 bigint, t2 bigint, t3 bigint, otros bigint)
language sql stable security definer set search_path to 'public' as $$
  with ent as (select distinct case p_level when 'campaign' then campaign_id when 'adset' then adset_id else ad_id end id from meta_ads
               union select '__adset_' || adset_id from meta_ads where p_level = 'ad'),
  raw as (select e.event_key, t.tier, case p_level when 'campaign' then ca.campaign_id when 'adset' then ca.adset_id else coalesce(ca.ad_id, '__adset_' || ca.adset_id) end rid
    from v_funnel_events e join v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid left join v_tier_contacto t on t.contact_id = e.contact_id
    where e.d between p_from and p_to and e.kind in ('calificada', 'calificada_jessik') and vista_total())
  select case when rid is null then '__sin_id' when not exists (select 1 from ent where ent.id = rid) then '__otra_cuenta' else rid end,
    count(distinct event_key) filter (where tier = 'T1'), count(distinct event_key) filter (where tier = 'T2'), count(distinct event_key) filter (where tier = 'T3'), count(distinct event_key) filter (where coalesce(tier, '') not in ('T1', 'T2', 'T3'))
  from raw group by 1
$$;
revoke all on function public.dash_oferta() from public, anon; grant execute on function public.dash_oferta() to authenticated;
revoke all on function public.report_tiers(date, date, text) from public, anon; grant execute on function public.report_tiers(date, date, text) to authenticated;

-- ═══ dash_oferta_agendas_que_cuentan ═══
create or replace function public.dash_oferta() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare todo boolean := ve_todo(); yo text := my_closer();
begin
  if not (is_member() or todo) then return null; end if;
  return jsonb_build_object(
    'tiers', coalesce((select jsonb_agg(jsonb_build_array(t.contact_id, t.persona, t.tier, t.grupo)) from v_tier_contacto t
      where t.contact_id in (select contact_id from com_calls_snap where todo or closer = yo union select contact_id from com_agendas_snap where todo or closer = yo union select contact_id from com_opps_snap where todo or closer = yo)), '[]'),
    'cargas', coalesce((select jsonb_agg(jsonb_build_object('id', k.cita_id, 'vino', k.vino, 'oferta', k.oferta, 'plan', k.plan, 'minuto', k.minuto_precio, 'pago', k.pidio_pago, 'objecion', k.objecion, 'frase', k.frase, 'proxima', k.proxima, 'cobrado', k.cobrado)) from com_llamada_carga k where todo or k.closer = yo), '[]'),
    'objeciones', coalesce((select jsonb_agg(jsonb_build_object('contact_id', s.contact_id, 'fecha', s.call_date, 'o', to_jsonb(s.objeciones))) from sheet_calls s where s.call_date >= dashboard_desde() and s.contact_id is not null and cardinality(s.objeciones) > 0 and (todo or s.closer = yo)), '[]'),
    'metas', coalesce((select jsonb_agg(to_jsonb(m)) from metas_mes m), '[]'),
    -- agendas de anuncios que cuentan (regla de 14 días), por día y tier: mismos eventos que la pestaña Ads
    'agendas_ads', case when vista_total() then coalesce((select jsonb_agg(jsonb_build_array(z.d, z.tier, z.n)) from (
      select e.d, coalesce(t.tier, 'Sin dato') tier, count(distinct e.event_key) n from v_funnel_events e join v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid left join v_tier_contacto t on t.contact_id = e.contact_id
      where e.d >= dashboard_desde() and e.kind in ('calificada', 'calificada_jessik') group by 1, 2) z), '[]') end,
    'gasto', case when vista_total() then coalesce((select jsonb_agg(jsonb_build_array(d, u)) from (select i.date d, round(sum(i.spend), 2) u from meta_insights_daily i where i.date >= dashboard_desde() group by 1) z), '[]') end);
end $$;
-- El formulario de cada llamada suma «qué plan se ofreció». Si la versión vieja del dashboard no lo manda, no lo borra.
create or replace function public.com_guardar_plan(p_cita text, p_plan text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (vista_total() or my_closer() = (select closer from com_llamada_carga where cita_id = p_cita)) then raise exception 'Sin permiso para cargar esto'; end if;
  update com_llamada_carga set plan = nullif(p_plan, '') where cita_id = p_cita;
end $$;
revoke all on function public.com_guardar_plan(text, text) from public, anon; grant execute on function public.com_guardar_plan(text, text) to authenticated;

-- ═══ dash_oferta_hoja ═══
CREATE OR REPLACE FUNCTION public.dash_oferta()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare todo boolean := ve_todo(); yo text := my_closer();
begin
  if not (is_member() or todo) then return null; end if;
  return jsonb_build_object(
    'tiers', coalesce((select jsonb_agg(jsonb_build_array(t.contact_id, t.persona, t.tier, t.grupo)) from v_tier_contacto t
      where t.contact_id in (select contact_id from com_calls_snap where todo or closer = yo union select contact_id from com_agendas_snap where todo or closer = yo union select contact_id from com_opps_snap where todo or closer = yo)), '[]'),
    'cargas', coalesce((select jsonb_agg(jsonb_build_object('id', k.cita_id, 'vino', k.vino, 'oferta', k.oferta, 'plan', k.plan, 'minuto', k.minuto_precio, 'pago', k.pidio_pago, 'objecion', k.objecion, 'frase', k.frase, 'proxima', k.proxima, 'cobrado', k.cobrado)) from com_llamada_carga k where todo or k.closer = yo), '[]'),
    'objeciones', coalesce((select jsonb_agg(jsonb_build_object('contact_id', s.contact_id, 'fecha', s.call_date, 'o', to_jsonb(s.objeciones))) from sheet_calls s where s.call_date >= dashboard_desde() and s.contact_id is not null and cardinality(s.objeciones) > 0 and (todo or s.closer = yo)), '[]'),
    -- personas con oferta anotada en la planilla vieja: sirve para avisar cuando el CRM dice que no la hubo
    'oferta_hoja', coalesce((select jsonb_agg(distinct coalesce(dash_persona(c.email_norm, c.phone_norm, s.contact_id), dash_persona(s.email_norm, s.phone_norm, 'fila-' || s.row_num)))
      from sheet_calls s left join ghl_contacts c on c.id = s.contact_id where s.call_date >= dashboard_desde() and s.estado_llamada = 'Asistió' and s.oferta_hecha and (todo or dash_closer(s.closer) = yo)), '[]'),
    'metas', coalesce((select jsonb_agg(to_jsonb(m)) from metas_mes m), '[]'),
    -- agendas de anuncios que cuentan (regla de 14 días), por día y tier: mismos eventos que la pestaña Ads
    'agendas_ads', case when vista_total() then coalesce((select jsonb_agg(jsonb_build_array(z.d, z.tier, z.n)) from (
      select e.d, coalesce(t.tier, 'Sin dato') tier, count(distinct e.event_key) n from v_funnel_events e join v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid left join v_tier_contacto t on t.contact_id = e.contact_id
      where e.d >= dashboard_desde() and e.kind in ('calificada', 'calificada_jessik') group by 1, 2) z), '[]') end,
    'gasto', case when vista_total() then coalesce((select jsonb_agg(jsonb_build_array(d, u)) from (select i.date d, round(sum(i.spend), 2) u from meta_insights_daily i where i.date >= dashboard_desde() group by 1) z), '[]') end);
end $function$;

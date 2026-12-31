-- 31-12-2026 (Agustín): parte de Funnel en el dashboard. Solo tráfico de anuncios.
-- Página: landing_eventos (uno por persona y evento), desde el 30-12, cuando se prendieron los anuncios con la página nueva.
-- Antes de esa fecha solo hay clics y visitas de Meta: propio = false y el VSL va en null.
-- Agendas, calificadas y nicho: las mismas de Anuncios (v_funnel_events). Asistencia y compra: de esas mismas personas.
create or replace function public.dash_funnel(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare
  ini constant date := '2026-12-30';
  propio boolean := p_to >= ini;
  d0 date := case when p_to >= ini then greatest(p_from, ini) else p_from end;
  r jsonb;
begin
  if not vista_total() then return null; end if;
  with camp as (select adset_id, ad_id, campaign_id, campaign_name from meta_ads),
  por_nombre as (select campaign_name, max(campaign_id) id from camp group by 1),
  por_adset as (select adset_id, max(campaign_id) id from camp group by 1),
  -- una fila por persona (navegador) que entró por un anuncio
  p as (
    select sid, max(lp) lp, bool_or(movil) movil, min(created_at at time zone dash_tz())::date d,
      bool_or(evento = 'play') play, bool_or(evento = 'mitad') mitad, bool_or(evento = 'boton') boton,
      bool_or(evento = 'calendario') calendario, bool_or(evento = 'agendo') agendo,
      max(utms ->> 'utm_term') term, max(utms ->> 'utm_campaign') nombre
    from landing_eventos
    where ab and sid not like 'prueba-%' and host in ('www.300x.media', '300x.media')
      and coalesce(utms ->> 'red', '') not in ('32934', '54115', '63293', '149642') -- revisores de Meta
      and created_at >= ini::timestamp at time zone dash_tz()
    group by sid
  ),
  pc as (select p.*, coalesce(a.id, n.id) campaign_id from p left join por_adset a on a.adset_id = p.term left join por_nombre n on n.campaign_name = p.nombre),
  -- agendas pagas, con la página que vio cada contacto
  ag0 as (
    select e.contact_id, e.event_key, min(e.d) d, bool_or(e.kind in ('calificada', 'calificada_jessik')) calif, bool_or(e.kind = 'agenda') agenda
    from v_funnel_events e where e.kind in ('agenda', 'calificada', 'calificada_jessik') group by 1, 2
  ),
  ag as (
    select ag0.*, ca.campaign_id, substring(coalesce(c.last_url, c.first_url) from '[?&]lp=(larga|vsl)') lp,
      ag0.calif and coalesce(t.tier in ('T1', 'T2', 'T3'), false) nicho,
      exists (select 1 from ghl_appointments x where x.contact_id = ag0.contact_id and not coalesce(x.deleted, false) and x.start_time < now()
              and x.date_added >= (ag0.d - 1) and x.status not in ('cancelled', 'invalid')) paso,
      exists (select 1 from v_funnel_events x where x.contact_id = ag0.contact_id and x.kind = 'asistencia' and x.d >= ag0.d) asistio,
      exists (select 1 from v_funnel_events x where x.contact_id = ag0.contact_id and x.kind = 'cierre' and x.d >= ag0.d) compro
    from ag0 join v_contact_attribution ca on ca.contact_id = ag0.contact_id and ca.is_paid
    left join ghl_contacts c on c.id = ag0.contact_id left join v_tier_contacto t on t.contact_id = ag0.contact_id
    where ag0.d >= '2026-10-01'
  ),
  m as (select date d, campaign_id, sum(spend) gasto, sum(link_clicks) clics, sum(landing_page_views) lpv from meta_insights_daily where date >= '2026-10-01' group by 1, 2),
  pag as (select 'todas' k, * from pc where d between d0 and p_to),
  tot_pag as (select count(*) visitas, count(*) filter (where play) play, count(*) filter (where mitad) mitad, count(*) filter (where boton) boton,
      count(*) filter (where calendario) calendario, count(*) filter (where agendo) agendo from pag),
  tot_ag as (select count(distinct event_key) filter (where agenda) agendas, count(distinct event_key) filter (where calif) calificadas, count(distinct event_key) filter (where nicho) nicho,
      count(distinct contact_id) filter (where nicho and paso) nicho_paso, count(distinct contact_id) filter (where nicho and paso and asistio) nicho_asistio, count(distinct contact_id) filter (where nicho and compro) nicho_compro,
      count(distinct contact_id) filter (where paso) paso, count(distinct contact_id) filter (where paso and asistio) asistio, count(distinct contact_id) filter (where compro) compro from ag where d between d0 and p_to),
  tot_m as (select coalesce(sum(gasto), 0) gasto, coalesce(sum(clics), 0) clics, coalesce(sum(lpv), 0) lpv from m where d between d0 and p_to),
  -- segundos del VSL vistos con sonido, de las personas del período (se guarda desde el 31-12; tabla en 2026-12-31_vsl_segundos.sql)
  vv as (select v.segundos s, v.duracion dur, pag.lp from landing_vsl v join pag on pag.sid = v.sid)
  select jsonb_build_object(
    'vsl', (select jsonb_build_object('desde', (select min(created_at) from landing_vsl where sid not like 'prueba-%'), 'personas', count(*), 'duracion', max(dur),
        'mediana', percentile_cont(0.5) within group (order by s), 'terminaron', count(*) filter (where s >= dur * 0.95),
        'puntos', (select jsonb_agg(jsonb_build_object('t', t, 'n', (select count(*) from vv where s >= t), 'larga', (select count(*) from vv where s >= t and lp = 'larga'), 'vsl', (select count(*) from vv where s >= t and lp = 'vsl')) order by t)
          from generate_series(0, (select max(dur) from vv), 30) t)) from vv),
    'inicio', ini, 'desde', d0, 'hasta', p_to, 'propio', propio,
    'total', (select to_jsonb(tot_m) from tot_m) || (select to_jsonb(tot_ag) from tot_ag) || case when propio then (select to_jsonb(tot_pag) from tot_pag) else '{}'::jsonb end,
    'video', (select jsonb_agg(z) from (select lp, play, count(*) personas, count(*) filter (where mitad) mitad, count(*) filter (where agendo) agendaron from pag group by 1, 2 order by 1, 2) z),
    'equipo', (select jsonb_agg(z) from (select movil, count(*) visitas, count(*) filter (where play) play, count(*) filter (where mitad) mitad, count(*) filter (where calendario) calendario, count(*) filter (where agendo) agendaron from pag group by 1 order by 1 desc) z),
    -- la prueba de las dos páginas se mira siempre completa, sin importar el período
    'ab', (select jsonb_agg(to_jsonb(v) || to_jsonb(g) order by v.lp) from
        (select lp, count(*) visitas, count(*) filter (where play) play, count(*) filter (where mitad) mitad, count(*) filter (where boton) boton, count(*) filter (where calendario) calendario from pc group by 1) v
        left join lateral (select count(distinct event_key) filter (where agenda) agendas, count(distinct event_key) filter (where calif) calificadas, count(distinct event_key) filter (where nicho) nicho,
          count(distinct contact_id) filter (where paso) paso, count(distinct contact_id) filter (where paso and asistio) asistio, count(distinct contact_id) filter (where compro) compro from ag where ag.lp = v.lp and ag.d >= ini) g on true),
    'campanas', (select jsonb_agg(z order by z.gasto desc nulls last, z.visitas desc) from (
        select k.id, coalesce((select max(campaign_name) from camp where campaign_id = k.id), 'Sin campaña identificada') nombre, coalesce(x.gasto, 0) gasto, coalesce(x.clics, 0) clics,
          case when propio then coalesce(v.visitas, 0) else coalesce(x.lpv, 0) end visitas, v.play, v.mitad, v.calendario, coalesce(g.agendas, 0) agendas, coalesce(g.nicho, 0) nicho
        from (select coalesce(campaign_id, '') id from m where d between d0 and p_to union select coalesce(campaign_id, '') from pag union select coalesce(campaign_id, '') from ag where d between d0 and p_to) k
        left join (select coalesce(campaign_id, '') id, sum(gasto) gasto, sum(clics) clics, sum(lpv) lpv from m where d between d0 and p_to group by 1) x on x.id = k.id
        left join (select coalesce(campaign_id, '') id, count(*) visitas, count(*) filter (where play) play, count(*) filter (where mitad) mitad, count(*) filter (where calendario) calendario from pag group by 1) v on v.id = k.id
        left join (select coalesce(campaign_id, '') id, count(distinct event_key) filter (where agenda) agendas, count(distinct event_key) filter (where nicho) nicho from ag where d between d0 and p_to group by 1) g on g.id = k.id) z),
    -- semana por semana, siempre con las visitas de Meta: es lo único comparable desde octubre
    'semanas', (select jsonb_agg(z order by z.sem) from (
        select s.sem, s.visitas, s.gasto, coalesce(g.agendas, 0) agendas, coalesce(g.nicho, 0) nicho
        from (select date_trunc('week', d)::date sem, sum(lpv) visitas, sum(gasto) gasto from m group by 1) s
        left join (select date_trunc('week', d)::date sem, count(distinct event_key) filter (where agenda) agendas, count(distinct event_key) filter (where nicho) nicho from ag group by 1) g using (sem)
        where s.visitas > 0) z)
  ) into r;
  return r;
end $f$;
revoke all on function public.dash_funnel(date, date) from public, anon;
grant execute on function public.dash_funnel(date, date) to authenticated, service_role;

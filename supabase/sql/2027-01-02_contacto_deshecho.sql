-- 02-01-2027 (Agustín): toda agenda entra en «Nueva Oportunidad» y el contacto se mide cuando Laura la pasa a «Intento de Triaje» al llamar.
-- Si alguien la devuelve a «Nueva Oportunidad», ese contacto no existió (Saverio San Lorenzo: 34 min sin que nadie lo llamara).
-- No cuenta como devolución la vuelta automática por una reagenda, ni la que viene después de otra agenda nueva.
create or replace function public.contacto_deshecho(p_opp text, p_at timestamptz) returns boolean
language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from ghl_opportunity_events r join ghl_etapas x on x.stage_id = r.stage_id and x.rol = 'entrada'
    where r.opp_id = p_opp and r.kind = 'stage' and r.at > p_at
      and not exists (select 1 from orden_pipeline_log l where l.opp_id = r.opp_id and l.ok and l.motivo = 'reagenda' and l.at between r.at - interval '10 minutes' and r.at + interval '10 minutes')
      and not exists (select 1 from ghl_opportunities o join ghl_appointments a on a.contact_id = o.contact_id where o.id = r.opp_id and not a.deleted and a.date_added > p_at and a.date_added <= r.at))
$f$;
revoke all on function public.contacto_deshecho(text, timestamptz) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.contacto_agendas'::regproc);
  n := replace(d, 'and es_contacto(e.stage_id, e.to_val)) contactado', 'and es_contacto(e.stage_id, e.to_val) and not contacto_deshecho(e.opp_id, e.at)) contactado');
  if n = d then raise exception 'contacto_agendas: no se encontró el texto'; end if;
  execute n;
  d := pg_get_functiondef('public.refresh_en_vivo'::regproc);
  n := replace(d, 'order by g.contact_id, coalesce(r.rol, '''') = ''intento'') z)', 'and not contacto_deshecho(e.opp_id, e.at) order by g.contact_id, coalesce(r.rol, '''') = ''intento'') z)');
  if n = d then raise exception 'refresh_en_vivo: no se encontró el texto'; end if;
  execute n;
end $do$;

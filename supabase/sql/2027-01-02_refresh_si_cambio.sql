-- 02-01-2027 (Agustín): Resumen y Equipo se recalculaban cada 20 min. Ahora, si hubo un cambio real (etapa, estado, cita o llamada cargada), se recalculan al minuto siguiente;
-- como mucho una vez cada 3 minutos (refresh_comercial tarda unos 4 s).
create or replace function private.refresh_si_cambio() returns boolean
language plpgsql security definer set search_path to 'public' as $f$
declare marca text; antes jsonb;
begin
  select concat_ws('/', (select max(id) from ghl_opportunity_events), (select max(id) from ghl_appointment_history), (select count(*) from ghl_appointments),
    (select extract(epoch from max(updated_at)) from com_llamada_carga), (select extract(epoch from max(updated_at)) from com_agenda_carga)) into marca;
  select value into antes from settings where key = 'refresh_vivo';
  if antes ->> 'marca' = marca or (antes ->> 'at')::timestamptz > now() - interval '170 seconds' then return false; end if;
  perform refresh_comercial();
  insert into settings (key, value, note) values ('refresh_vivo', jsonb_build_object('marca', marca, 'at', now()), 'Último cambio ya calculado (private.refresh_si_cambio)')
  on conflict (key) do update set value = excluded.value;
  return true;
end $f$;
revoke all on function private.refresh_si_cambio() from public, anon, authenticated;
select cron.schedule('refresh-si-cambio', '* * * * *', $$select pg_sleep(25); select private.refresh_si_cambio()$$);
-- Apagar: select cron.unschedule('refresh-si-cambio');

-- El botón Actualizar traía de Meta solo ayer y hoy: si nadie lo tocaba en 2 días, ese gasto no entraba nunca.
-- Ahora arranca el día anterior a la última carga buena de Meta (tope: 14 días).
create or replace function public.refresh_now()
 returns timestamp with time zone language plpgsql security definer set search_path to ''
as $function$
declare t timestamptz := now(); e jsonb; hoy date := (now() at time zone 'America/Los_Angeles')::date; ult date;
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  select value into e from public.settings where key = 'refresh_estado' for update;
  -- si hay uno corriendo (empezó hace < 3 min y no terminó el cálculo), se une a ese en vez de disparar otro
  if (e ->> 'inicio') is not null and (e ->> 'inicio')::timestamptz > t - interval '3 minutes'
     and coalesce((e ->> 'calculo_at')::timestamptz < (e ->> 'inicio')::timestamptz, true) then
    return (e ->> 'inicio')::timestamptz;
  end if;
  update public.settings set value = jsonb_build_object('inicio', t) where key = 'refresh_estado';
  update public.settings set value = to_jsonb(t) where key = 'last_refresh';
  select (max(r.started_at) at time zone 'America/Los_Angeles')::date into ult from public.sync_runs r where r.source = 'meta' and r.ok;
  perform private.call_fn('sync-meta', jsonb_build_object(
      'since', to_char(greatest(least(hoy, coalesce(ult, hoy)) - 1, hoy - 14), 'YYYY-MM-DD'),
      'until', to_char(hoy, 'YYYY-MM-DD')));
  perform private.call_fn('sync-ghl', '{"days_back":14}'::jsonb);
  return t;
end $function$;

-- 31-12-2026 · Dashboard rápido. Las consultas recalculaban en cada pedido la atribución, el tier y los eventos del embudo;
-- varias a la vez pasaban los 8 s y se caían (la inversión no se veía).
-- Ahora esas tres vistas leen una foto (private.snap_*) que se renueva con cada carga de GHL y de Meta.
-- El cálculo original queda en private.<vista>_vivo: para comparar, private.<vista>_vivo EXCEPT public.<vista>.
do $mig$
declare v text; cols text;
begin
  foreach v in array array['v_contact_attribution', 'v_tier_contacto', 'v_funnel_events'] loop
    execute format('create view private.%I as %s', v || '_vivo', pg_get_viewdef(('public.' || v)::regclass));
    execute format('create table private.%I as select * from private.%I', replace(v, 'v_', 'snap_'), v || '_vivo');
    select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute where attrelid = ('public.' || v)::regclass and attnum > 0 and not attisdropped;
    execute format('create or replace view public.%I as select %s from private.%I', v, cols, replace(v, 'v_', 'snap_'));
  end loop;
end $mig$;
-- solo la leen postgres y service_role; con invoker=true service_role perdería acceso a private
alter view public.v_tier_contacto set (security_invoker = false);
create unique index on private.snap_contact_attribution (contact_id);
create unique index on private.snap_tier_contacto (contact_id);
create index on private.snap_funnel_events (d, kind);
create index on private.snap_funnel_events (contact_id);
revoke all on private.snap_contact_attribution, private.snap_tier_contacto, private.snap_funnel_events,
  private.v_contact_attribution_vivo, private.v_tier_contacto_vivo, private.v_funnel_events_vivo from public, anon, authenticated;
analyze private.snap_contact_attribution; analyze private.snap_tier_contacto; analyze private.snap_funnel_events;

create or replace function private.refresh_atribucion() returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  delete from private.snap_contact_attribution where true; insert into private.snap_contact_attribution select * from private.v_contact_attribution_vivo;
  delete from private.snap_tier_contacto where true; insert into private.snap_tier_contacto select * from private.v_tier_contacto_vivo;
end $f$;
create or replace function private.refresh_eventos() returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  delete from private.snap_funnel_events where true; insert into private.snap_funnel_events select * from private.v_funnel_events_vivo;
end $f$;
revoke all on function private.refresh_atribucion(), private.refresh_eventos() from public, anon, authenticated;

-- refresh_comercial(): igual que antes, con la atribución primero y los eventos al final. El candado evita dos a la vez.
do $mig$
declare d text := pg_get_functiondef('public.refresh_comercial()'::regprocedure); n text;
begin
  n := replace(d, E'begin\n  delete from com_opps_snap where true;', E'begin\n  perform pg_advisory_xact_lock(311226);\n  perform private.refresh_atribucion();\n  delete from com_opps_snap where true;');
  n := replace(n, '  insert into settings (key, value, note) values (''comercial_refresh''', E'  perform private.refresh_eventos();\n  insert into settings (key, value, note) values (''comercial_refresh''');
  if n !~ 'refresh_atribucion' or n !~ 'refresh_eventos' then raise exception 'refresh_comercial cambió: revisar a mano'; end if;
  execute n;
end $mig$;

-- Cada carga de GHL (cada 20 min o por el botón) renueva la foto; si la pidió el botón, además lo marca.
create or replace function private.tr_refresh_tras_ghl() returns trigger language plpgsql security definer set search_path to '' as $f$
declare e jsonb; boton boolean; falla text;
begin
  select value into e from public.settings where key = 'refresh_estado';
  boton := (e ->> 'inicio') is not null and (e ->> 'calculo_at') is null and new.started_at >= (e ->> 'inicio')::timestamptz - interval '2 seconds';
  begin
    perform public.refresh_comercial();
  exception when query_canceled then falla := 'tardó demasiado'; when others then falla := left(sqlerrm, 200);
  end;
  if boton then
    update public.settings set value = value || jsonb_strip_nulls(jsonb_build_object('calculo_at', now(), 'ghl_ok', coalesce(new.ok, false), 'calculo_error', falla)) where key = 'refresh_estado';
  end if;
  if falla is not null then raise warning 'refresh_comercial: %', falla; end if;
  return new;
end $f$;

-- Meta trae anuncios nuevos: la atribución se recalcula también al terminar esa carga.
create or replace function private.tr_refresh_tras_meta() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  begin
    perform pg_advisory_xact_lock(311226);
    perform private.refresh_atribucion(); perform private.refresh_eventos();
  exception when query_canceled then raise warning 'refresh tras meta: tardó demasiado'; when others then raise warning 'refresh tras meta: %', sqlerrm;
  end;
  return new;
end $f$;
drop trigger if exists sync_runs_refresh_tras_meta on public.sync_runs;
create trigger sync_runs_refresh_tras_meta after update of finished_at on public.sync_runs for each row
  when (new.source = 'meta' and old.finished_at is null and new.finished_at is not null) execute function private.tr_refresh_tras_meta();

-- Rango a pedirle a Meta: desde el día anterior a la última carga buena (tope 14 días).
create or replace function private.rango_meta() returns jsonb language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object('since', to_char(greatest(least(h.hoy, coalesce(u.ult, h.hoy)) - 1, h.hoy - 14), 'YYYY-MM-DD'), 'until', to_char(h.hoy, 'YYYY-MM-DD'))
  from (select (now() at time zone 'America/Los_Angeles')::date hoy) h,
       (select (max(r.started_at) at time zone 'America/Los_Angeles')::date ult from public.sync_runs r where r.source = 'meta' and r.ok) u
$f$;
revoke all on function private.rango_meta() from public, anon, authenticated;

-- El botón ya no pasa por la cola de pg_net (esperaba a que terminaran otros procesos, hasta 60 s):
-- la función «actualizar» llama directo a sync-meta y sync-ghl. Solo service_role.
create or replace function public.refresh_arrancar(p_user uuid) returns jsonb language plpgsql security definer set search_path to '' as $f$
declare t timestamptz := now(); e jsonb;
begin
  if not exists (select 1 from public.dashboard_members m where m.user_id = p_user) then return null; end if;
  select value into e from public.settings where key = 'refresh_estado' for update;
  if (e ->> 'inicio') is not null and (e ->> 'inicio')::timestamptz > t - interval '90 seconds' and (e ->> 'calculo_at') is null then
    return jsonb_build_object('inicio', e -> 'inicio', 'nuevo', false);
  end if;
  update public.settings set value = jsonb_build_object('inicio', t) where key = 'refresh_estado';
  update public.settings set value = to_jsonb(t) where key = 'last_refresh';
  return jsonb_build_object('inicio', t, 'nuevo', true, 'meta', private.rango_meta(), 'clave', private.get_sync_key());
end $f$;
revoke all on function public.refresh_arrancar(uuid) from public, anon, authenticated;
grant execute on function public.refresh_arrancar(uuid) to service_role;

-- Costo por agenda en GHL: cambiaba con cada carga de Meta y reescribía ~380 oportunidades. Ahora se retoca de madrugada;
-- durante el día solo si faltaba o si pasó de/a cero.
do $mig$
declare d text := pg_get_functiondef('public.enriquecer_oportunidades()'::regprocedure); n text; r text;
begin
  r := '(e.costo_actual is null or (e.costo = 0) <> (e.costo_actual = 0) or extract(hour from now() at time zone ''UTC'') between 7 and 9)';
  n := replace(d, 'where e.costo is not null and e.costo is distinct from e.costo_actual', 'where e.costo is not null and e.costo is distinct from e.costo_actual and ' || r);
  n := replace(n, 'or (e.costo is not null and e.costo is distinct from e.costo_actual)', 'or (e.costo is not null and e.costo is distinct from e.costo_actual and ' || r || ')');
  if (length(n) - length(d)) < 2 * length(r) then raise exception 'enriquecer_oportunidades cambió: revisar a mano'; end if;
  execute n;
end $mig$;

-- Meta solo (cada 30 min). El 28-11 se había dejado a mano; el 31-12 Agustín pidió no esperar más la inversión.
-- Para volver atrás: select cron.unschedule('sync-meta');
select cron.schedule('sync-meta', '6,36 * * * *', $c$select private.call_fn('sync-meta', private.rango_meta())$c$);

-- Comercial, «El día»: mismas cifras en la mitad de tiempo (comprobado igual en 4 fechas).
do $mig$ declare d text; n text; begin
d := pg_get_functiondef('public.control_diario_core(date,text,integer)'::regprocedure);
n := replace(d, 'join ghl_opportunity_events e on e.opp_id = g.id and e.kind = ''stage''', 'join ghl_opportunity_events e on e.opp_id = g.id and e.kind = ''stage'' and e.to_val ~ ''(P1|P3|P5|Reserva|Cerrado|2da|No Show|Llamada Confirmada|Agenda Contactada)''');
n := replace(n, E'\nbase as (\n', E'\ncal as materialized (select appt_id from calificadas_que_cuentan()),\nbase as materialized (\n');
n := replace(n, 'in (select appt_id from calificadas_que_cuentan()))', 'in (select appt_id from cal))');
if n !~ 'cal as materialized' or n ~ 'from calificadas_que_cuentan\(\)\)\)' then raise exception 'control_diario_core cambió: revisar a mano'; end if;
execute n;
end $mig$;

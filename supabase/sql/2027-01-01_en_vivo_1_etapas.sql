-- 01-01-2027 (Agustín): etapas del pipeline de venta por ID. El 1-1 se renombraron en GHL («Triaje» → «Nueva Oportunidad», «Agenda» → «Intento de Triaje»)
-- y se borró «Agenda Contactada»; todo lo que buscaba por el nombre viejo dejó de encontrar leads.
-- ghl_etapas.rol dice qué significa cada etapa; ghl-vivo mantiene el nombre al día y NUNCA toca el rol.
insert into public.ghl_etapas (stage_id, pipeline_id, nombre, posicion, rol, visto_at) values
  ('ec4d462e-1cef-4e90-8e92-2283351a34aa', 'kW8pBFCaVVZJ1pw9okvh', 'Nueva Oportunidad', 0, 'entrada', now()),
  ('5414ec3b-5628-4704-bdfb-c10de37c4fa6', 'kW8pBFCaVVZJ1pw9okvh', 'Intento de Triaje', 1, 'intento', now()),
  ('a6f8eec7-5992-422a-8165-8d469bdef2b9', 'kW8pBFCaVVZJ1pw9okvh', 'Llamada Confirmada', 2, 'confirmada', now()),
  ('34d84cc2-1d35-4345-a31f-7534c453e7e2', 'kW8pBFCaVVZJ1pw9okvh', 'Canceladas', 3, 'otra', now()),
  ('0b87b0fc-d736-4829-80d0-09a9ae8c4f0f', 'kW8pBFCaVVZJ1pw9okvh', 'No Show', 4, 'otra', now()),
  ('719f67a7-5055-4e75-a74e-f5d66702907b', 'kW8pBFCaVVZJ1pw9okvh', '2da Llamada Agenda', 5, 'otra', now()),
  ('5be38ee4-7905-441e-8c27-f241c0673fec', 'kW8pBFCaVVZJ1pw9okvh', 'Reagenda', 6, 'otra', now()),
  ('08400d43-c052-4aa0-95d1-0d701c97face', 'kW8pBFCaVVZJ1pw9okvh', 'P1 - No tiene interés en este momento', 7, 'otra', now()),
  ('00c394aa-2278-431d-a964-9883ddd52b6a', 'kW8pBFCaVVZJ1pw9okvh', 'P3 - Interés pero no puede ahora', 8, 'otra', now()),
  ('79e3ee86-9c96-4452-abd6-a5cabf4bd0fc', 'kW8pBFCaVVZJ1pw9okvh', 'P5 - Compra este mes', 9, 'otra', now()),
  ('2f3d001a-8714-4265-ac61-83d06c0cc0d3', 'kW8pBFCaVVZJ1pw9okvh', 'Reserva', 10, 'otra', now()),
  ('548a9205-8a88-4870-be43-b25f02c2f71b', 'kW8pBFCaVVZJ1pw9okvh', 'Cerrado - Contrato', 11, 'otra', now()),
  ('491091ec-726d-41cf-9b57-37f9ba8dbbaf', 'kW8pBFCaVVZJ1pw9okvh', 'No Califica', 12, 'otra', now())
on conflict (stage_id) do update set nombre = excluded.nombre, posicion = excluded.posicion, rol = excluded.rol, visto_at = excluded.visto_at;

-- Qué significa una etapa guardada por nombre (fotos com_*_snap). Primero el nombre actual de cada ID; si no, lo que quería decir el nombre viejo.
create or replace function public.etapa_rol(p_etapa text) returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce((select rol from ghl_etapas where nombre = p_etapa order by visto_at desc nulls last limit 1),
                  case p_etapa when 'Triaje' then 'entrada' when 'Agenda' then 'intento' when 'Agenda Contactada' then 'triaje' end)
$$;
create or replace function public.etapa_previa(p_etapa text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(etapa_rol(p_etapa) in ('entrada', 'intento', 'triaje', 'confirmada'), false)
$$;
-- ¿Este movimiento significa que el setter lo contactó? 'Agenda' es el nombre viejo de 5414…: en ese entonces era la entrada, no un contacto.
create or replace function public.es_contacto(p_stage text, p_nombre text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(p_nombre in ('Agenda Contactada', 'Llamada Confirmada'), false)
      or (p_nombre is distinct from 'Agenda' and exists (select 1 from ghl_etapas where stage_id = p_stage and rol in ('intento', 'triaje', 'confirmada')))
$$;
-- El workflow «02 - Agendas VSL» mueve la oportunidad segundos después de la reserva: eso no es un contacto.
create or replace function public.movimiento_automatico(p_contact text, p_at timestamptz) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from ghl_appointments a where a.contact_id = p_contact and p_at between a.date_added - interval '5 seconds' and a.date_added + interval '1 minute')
$$;
revoke all on function public.etapa_rol(text), public.etapa_previa(text), public.es_contacto(text, text), public.movimiento_automatico(text, timestamptz) from public, anon, authenticated;
grant execute on function public.etapa_rol(text), public.etapa_previa(text), public.es_contacto(text, text), public.movimiento_automatico(text, timestamptz) to service_role;
grant execute on function public.etapa_rol(text), public.etapa_previa(text) to authenticated;

-- El historial guarda el ID de la etapa de destino
create or replace function public.track_opportunity_events() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if tg_op = 'INSERT' then
    insert into ghl_opportunity_events (opp_id, at, kind, to_val, stage_id) values (new.id, coalesce(new.created_at, now()), 'created', new.stage_name, new.stage_id);
    -- Movida antes del primer sync: GHL informa la hora real del último cambio de etapa
    if new.last_stage_change_at > new.created_at + interval '1 minute' then
      insert into ghl_opportunity_events (opp_id, at, kind, to_val, stage_id) values (new.id, new.last_stage_change_at, 'stage', new.stage_name, new.stage_id);
    end if;
    if new.status is distinct from 'open' then
      insert into ghl_opportunity_events (opp_id, at, kind, to_val) values (new.id, coalesce(new.last_status_change_at, new.created_at, now()), 'status', new.status);
    end if;
  else
    if new.stage_id is distinct from old.stage_id then
      insert into ghl_opportunity_events (opp_id, at, kind, from_val, to_val, stage_id)
      values (new.id, coalesce(new.last_stage_change_at, now()), 'stage', old.stage_name, new.stage_name, new.stage_id);
    end if;
    if new.status is distinct from old.status then
      insert into ghl_opportunity_events (opp_id, at, kind, from_val, to_val)
      values (new.id, coalesce(new.last_status_change_at, now()), 'status', old.status, new.status);
    end if;
  end if;
  return new;
end $function$;

-- Lo ya guardado: se completa el ID solo donde falta (no cambia nombres, horas ni filas)
update public.ghl_opportunity_events e set stage_id = m.stage_id
from public.ghl_opportunities o, (select nombre, stage_id from public.ghl_etapas
  union all values ('Triaje', 'ec4d462e-1cef-4e90-8e92-2283351a34aa'), ('Agenda', '5414ec3b-5628-4704-bdfb-c10de37c4fa6')) m
where o.id = e.opp_id and o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and e.stage_id is null and e.kind in ('created', 'stage') and e.to_val = m.nombre;

-- Freno: sync-ghl lee 1.250 oportunidades y tarda; si en el medio ghl-vivo guardó algo más nuevo, la lectura vieja no lo pisa
create or replace function public.freno_lectura_vieja() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.updated_at < old.updated_at then return null; end if;
  return new;
end $$;
drop trigger if exists a_freno_lectura_vieja on public.ghl_opportunities;
create trigger a_freno_lectura_vieja before update on public.ghl_opportunities for each row execute function public.freno_lectura_vieja();

-- Lo que buscaba etapas por el nombre viejo. Cada reemplazo tiene que encontrar su texto o la migración entera falla.
create or replace function pg_temp.cambiar(p_fn text, p_viejo text, p_nuevo text, p_veces int) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn::regprocedure); n int := (length(d) - length(replace(d, p_viejo, ''))) / length(p_viejo);
begin
  if n <> p_veces then raise exception '% : esperaba % veces «%», hay %', p_fn, p_veces, p_viejo, n; end if;
  execute replace(d, p_viejo, p_nuevo);
end $$;
select pg_temp.cambiar('public.mi_dia(text)', 'o.etapa in (''Triaje'', ''Agenda'', ''Agenda Contactada'', ''Llamada Confirmada'')', 'etapa_previa(o.etapa)', 1);
select pg_temp.cambiar('public.comercial_core(date,date)', 'o.etapa in (''Triaje'', ''Agenda'', ''Agenda Contactada'', ''Llamada Confirmada'')', 'etapa_previa(o.etapa)', 1);
select pg_temp.cambiar('public.setter(date,date)', 'v.etapa in (''Triaje'', ''Agenda'')', 'etapa_rol(v.etapa) in (''entrada'', ''intento'')', 1);
select pg_temp.cambiar('public.setter_equipo(date,date)', 'v.etapa in (''Triaje'', ''Agenda'')', 'etapa_rol(v.etapa) in (''entrada'', ''intento'')', 1);
select pg_temp.cambiar('public.control_cierre_core(timestamptz)', 'o2.etapa not in (''Triaje'', ''Agenda'', ''Agenda Contactada'', ''Llamada Confirmada'')', 'not etapa_previa(o2.etapa)', 1);
select pg_temp.cambiar('public.control_cierre_core(timestamptz)', 'x.etapa in (''Triaje'', ''Agenda'', ''Agenda Contactada'', ''Llamada Confirmada'')', 'etapa_previa(x.etapa)', 1);
select pg_temp.cambiar('public.control_cierre_core(timestamptz)', 'v.etapa in (''Agenda'', ''Triaje'')', 'etapa_rol(v.etapa) in (''entrada'', ''intento'')', 1);
-- Contactada sin confirmar: ya la movió alguien y todavía no está en «Llamada Confirmada»
select pg_temp.cambiar('public.control_cierre_core(timestamptz)', 'x.etapa = ''Agenda Contactada'' and', 'etapa_rol(x.etapa) in (''intento'', ''triaje'') and x.id in (select v2.id from v_setter_agendas v2 where v2.contactada is not null) and', 1);
select pg_temp.cambiar('public.control_cierre_persona(text,timestamptz)', 'Contactar y mover a "Agenda Contactada" (o "Llamada Confirmada" si confirmó)', 'Contactar y mover la oportunidad a "Llamada Confirmada" si confirmó, o a "Intento de Triaje" si todavía no', 1);
select pg_temp.cambiar('public.control_diario_core(date,text,integer)', 'select per.p, e.at, e.to_val from per', 'select per.p, e.at, e.to_val, es_contacto(e.stage_id, e.to_val) and (e.to_val in (''Agenda Contactada'', ''Llamada Confirmada'') or not movimiento_automatico(g.contact_id, e.at)) contacto from per', 1);
select pg_temp.cambiar('public.control_diario_core(date,text,integer)', 'e.to_val ~ ''(P1|P3|P5|Reserva|Cerrado|2da|No Show|Llamada Confirmada|Agenda Contactada)''', '(e.to_val ~ ''(P1|P3|P5|Reserva|Cerrado|2da|No Show|Llamada Confirmada|Agenda Contactada)'' or es_contacto(e.stage_id, e.to_val))', 1);
select pg_temp.cambiar('public.control_diario_core(date,text,integer)', 'ev.to_val in (''Llamada Confirmada'', ''Agenda Contactada'')', 'ev.contacto', 1);

do $$
declare v text := pg_get_viewdef('public.v_setter_agendas'::regclass); q text;
begin
  q := replace(v, '(e.to_val = ''Agenda''::text)', '((e.to_val = ''Agenda''::text) OR (e.kind = ''stage''::text AND e.stage_id = ''5414ec3b-5628-4704-bdfb-c10de37c4fa6''::text AND movimiento_automatico(o.contact_id, e.at)))');
  if q = v then raise exception 'v_setter_agendas: no encontré la entrada'; end if;
  v := q;
  q := replace(v, '(e.to_val = ANY (ARRAY[''Agenda Contactada''::text, ''Llamada Confirmada''::text]))', '(es_contacto(e.stage_id, e.to_val) AND (e.kind = ''stage''::text OR e.to_val = ANY (ARRAY[''Agenda Contactada''::text, ''Llamada Confirmada''::text])) AND (e.to_val = ANY (ARRAY[''Agenda Contactada''::text, ''Llamada Confirmada''::text]) OR NOT movimiento_automatico(o.contact_id, e.at)))');
  if (length(q) - length(replace(q, 'es_contacto', ''))) / 11 <> 3 then raise exception 'v_setter_agendas: esperaba 3 contactos'; end if;
  execute 'create or replace view public.v_setter_agendas as ' || q;
end $$;

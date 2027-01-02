-- 02-01-2027 (Agustín): el pipeline pasa de 13 a 11 etapas. «Canceladas» + «Reagenda» = «Por reagendar»; «P5» + «2da Llamada» = «Seguimiento caliente»;
-- P3 = «Seguimiento a futuro»; P1 = «No interesado»; «Cerrado - Contrato» = «Cerrado». Los IDs que quedan son los de siempre.
-- La base sigue guardando el nombre interno de siempre (P1, P3, P5, Canceladas…), porque de él dependen las cuentas y el historial; el nombre nuevo se muestra en la web.
-- El reordenamiento no es un movimiento del equipo: no deja evento ni cambia la fecha de la etapa, así ningún número se mueve.
create table if not exists public.etapa_reorden (
  opp_id text primary key, contact_id text, de_stage_id text not null, de_nombre text not null, a_stage_id text not null,
  etapa_desde timestamptz, creado timestamptz not null default now(), movido_at timestamptz, respuesta text);
alter table public.etapa_reorden enable row level security;
revoke all on public.etapa_reorden from anon, authenticated;
create index if not exists etapa_reorden_contacto on public.etapa_reorden (contact_id);

create or replace function public.etapa_interna() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare r etapa_reorden;
begin
  if new.pipeline_id is distinct from 'kW8pBFCaVVZJ1pw9okvh' then return new; end if;
  new.stage_name := case new.stage_id
    when '79e3ee86-9c96-4452-abd6-a5cabf4bd0fc' then 'P5 - Compra este mes'
    when '00c394aa-2278-431d-a964-9883ddd52b6a' then 'P3 - Interés pero no puede ahora'
    when '08400d43-c052-4aa0-95d1-0d701c97face' then 'P1 - No tiene interés en este momento'
    when '34d84cc2-1d35-4345-a31f-7534c453e7e2' then 'Canceladas'
    when '548a9205-8a88-4870-be43-b25f02c2f71b' then 'Cerrado - Contrato'
    else new.stage_name end;
  select * into r from etapa_reorden where opp_id = new.id and a_stage_id = new.stage_id;
  if found then new.last_stage_change_at := r.etapa_desde; end if;
  return new;
end $f$;
drop trigger if exists b_etapa_interna on public.ghl_opportunities;
create trigger b_etapa_interna before insert or update on public.ghl_opportunities for each row execute function public.etapa_interna();

create or replace function public.track_opportunity_events() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if tg_op = 'INSERT' then
    insert into ghl_opportunity_events (opp_id, at, kind, to_val, stage_id) values (new.id, coalesce(new.created_at, now()), 'created', new.stage_name, new.stage_id);
    -- Movida antes del primer sync: GHL informa la hora real del último cambio de etapa
    if new.last_stage_change_at > new.created_at + (case when new.created_at >= pipeline_manual_desde() then interval '5 seconds' else interval '1 minute' end) then
      insert into ghl_opportunity_events (opp_id, at, kind, to_val, stage_id) values (new.id, new.last_stage_change_at, 'stage', new.stage_name, new.stage_id);
    end if;
    if new.status is distinct from 'open' then
      insert into ghl_opportunity_events (opp_id, at, kind, to_val) values (new.id, coalesce(new.last_status_change_at, new.created_at, now()), 'status', new.status);
    end if;
  else
    if new.stage_id is distinct from old.stage_id
      and not exists (select 1 from etapa_reorden r where r.opp_id = new.id and r.de_stage_id = old.stage_id and r.a_stage_id = new.stage_id) then
      insert into ghl_opportunity_events (opp_id, at, kind, from_val, to_val, stage_id)
      values (new.id, coalesce(new.last_stage_change_at, now()), 'stage', old.stage_name, new.stage_name, new.stage_id);
      delete from etapa_reorden r where r.opp_id = new.id and r.a_stage_id = old.stage_id; -- el equipo ya lo movió: deja de ser «reordenado»
    end if;
    if new.status is distinct from old.status then
      insert into ghl_opportunity_events (opp_id, at, kind, from_val, to_val)
      values (new.id, coalesce(new.last_status_change_at, now()), 'status', old.status, new.status);
    end if;
  end if;
  return new;
end $f$;

-- Segunda llamada del closer (no suma como agenda nueva): estaba en «2da Llamada Agenda» al reordenar, o la cita se creó estando ya en «Seguimiento caliente».
create or replace function public.es_segunda_llamada(p_contacto text, p_agendada timestamptz) returns boolean
language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from ghl_opportunities o where o.contact_id = p_contacto and o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and o.stage_name = '2da Llamada Agenda')
    or exists (select 1 from etapa_reorden r where r.contact_id = p_contacto and r.de_nombre = '2da Llamada Agenda')
    or exists (select 1 from ghl_opportunities o where o.contact_id = p_contacto and o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and o.stage_name = 'P5 - Compra este mes'
      and o.last_stage_change_at >= timestamptz '2027-01-02 17:00+00' and p_agendada >= o.last_stage_change_at - interval '1 day')
$f$;
revoke all on function public.es_segunda_llamada(text, timestamptz) from public, anon;
grant execute on function public.es_segunda_llamada(text, timestamptz) to authenticated, service_role;

-- Las cuatro cuentas que miraban «2da Llamada Agenda» usan la función; com_evidencia_pipeline no da por hecha la oferta a quien venía de «2da Llamada».
do $do$
declare f text; d text; n text;
begin
  foreach f in array array['agendas_brutas', 'agendas_calificadas_base', 'agendas_que_cuentan'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = f and p.pronamespace = 'public'::regnamespace;
    n := regexp_replace(d, 'exists ?\(select 1 from public\.ghl_opportunities (o|q) where \1\.contact_id ?= ?a\.contact_id and \1\.pipeline_id ?= ?''kW8pBFCaVVZJ1pw9okvh'' and \1\.stage_name ?= ?''2da Llamada Agenda''\)', 'public.es_segunda_llamada(a.contact_id, a.date_added)', 'g');
    if n = d then raise exception 'no se encontró la condición en %', f; end if;
    execute n;
  end loop;
  d := pg_get_viewdef('private.v_funnel_events_vivo'::regclass);
  n := regexp_replace(d, '\(EXISTS \( SELECT 1\s+FROM ghl_opportunities o\s+WHERE \(\(o\.contact_id = a\.contact_id\) AND \(o\.pipeline_id = ''kW8pBFCaVVZJ1pw9okvh''::text\) AND \(o\.stage_name = ''2da Llamada Agenda''::text\)\)\)\)', 'es_segunda_llamada(a.contact_id, a.date_added)');
  if n = d then raise exception 'no se encontró la condición en la vista'; end if;
  execute 'create or replace view private.v_funnel_events_vivo as ' || n;
  select pg_get_functiondef('public.com_evidencia_pipeline'::regproc) into d;
  n := replace(d, 'true, o.stage_name ~ ''(P3|P5|Reserva|Cerrado)'', false,', 'true, o.stage_name ~ ''(P3|P5|Reserva|Cerrado)'' and not exists (select 1 from etapa_reorden r where r.opp_id = o.id and r.de_nombre = ''2da Llamada Agenda''), false,');
  if n = d then raise exception 'no se encontró la condición en com_evidencia_pipeline'; end if;
  execute n;
end $do$;

-- Tiempo de contacto promedio en «En vivo» (pedido de Agustín) y nombre interno en el registro del orden automático.
do $do$
declare d text; n text;
begin
  select pg_get_functiondef('public.control_en_vivo'::regproc) into d;
  n := replace(d, '''n'', count(x), ''mediana'',', '''n'', count(x), ''promedio'', round(avg((x ->> ''minutos'')::numeric), 1), ''mediana'',');
  if n = d then raise exception 'control_en_vivo'; end if;
  execute n;
  select pg_get_functiondef('public.orden_pipeline_candidatos'::regproc) into d;
  n := replace(d, 'd.stage_name, t.stage_id, t.nombre, d.cita', 'd.stage_name, t.stage_id, case d.motivo when ''cancelada'' then ''Canceladas'' else t.nombre end, d.cita');
  if n = d then raise exception 'orden_pipeline_candidatos'; end if;
  execute n;
end $do$;

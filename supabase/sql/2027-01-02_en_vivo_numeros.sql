-- 02-01-2027 (Agustín): los números de arriba de «En vivo» son cinco: agendas nuevas, contactadas en los primeros 60 segundos, triajes realizados,
-- agendas confirmadas y asistencias del día. La asistencia es UNA sola cuenta (control_diario_core): la setter marca quién vino y todos ven lo mismo.
-- Contacto = pasar la oportunidad a «Intento de Triaje» o «Llamada Confirmada». Desde el 02-01 12:17 los leads nacen en «Nueva Oportunidad» y nadie los mueve solo,
-- así que el primer minuto ya se puede medir; antes se descartaba porque lo movía la automatización vieja.
create or replace function public.pipeline_manual_desde() returns timestamptz language sql immutable as $$ select '2027-01-02 15:17+00'::timestamptz $$;

do $m$
declare d text; n text;
begin
  -- 1) Si la etapa cambió entre la creación y la primera lectura, registrar el cambio aunque haya sido dentro del primer minuto
  d := pg_get_functiondef('public.track_opportunity_events()'::regprocedure);
  n := replace(d, $a$new.created_at + interval '1 minute' then$a$, $b$new.created_at + (case when new.created_at >= pipeline_manual_desde() then interval '5 seconds' else interval '1 minute' end) then$b$);
  if n = d then raise exception 'track_opportunity_events'; end if; execute n;
  -- 2) Contacto: contar también el primer minuto en los leads nuevos
  d := pg_get_functiondef('public.contacto_agendas(timestamptz)'::regprocedure);
  n := replace(d, $a$e.at > c.entro + interval '1 minute' and$a$, $b$e.at > c.entro + case when c.entro >= pipeline_manual_desde() then interval '0' else interval '1 minute' end and$b$);
  if n = d then raise exception 'contacto_agendas'; end if; execute n;
  -- 3) Foto de cada minuto: triajes de hoy hechos a mano y confirmación de las llamadas de hoy
  d := pg_get_functiondef('public.refresh_en_vivo()'::regprocedure);
  n := replace(d, $a$    'proximas', (select$a$, $b$    'triajes', (select coalesce(jsonb_agg(to_jsonb(z)), '[]') from (
      select distinct on (g.contact_id) g.contact_id, coalesce(ap.closer, 'Sin closer') closer, coalesce(r.rol, '') <> 'intento' realizado
      from ghl_opportunity_events e join ghl_opportunities g on g.id = e.opp_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' left join ghl_etapas r on r.stage_id = e.stage_id
      left join lateral (select coalesce(t.name, u.nombre) closer from ghl_appointments a left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
        where a.contact_id = g.contact_id and not a.deleted order by a.start_time desc limit 1) ap on true
      where e.kind = 'stage' and e.at >= hoy::timestamp at time zone dash_tz() and coalesce(e.from_val, 'Nueva Oportunidad') in ('Nueva Oportunidad', 'Intento de Triaje')
        and (r.rol in ('intento', 'confirmada') or e.to_val in ('No Califica', 'Canceladas', 'Reagenda'))
        and not (e.to_val in ('No Califica', 'Canceladas') and movimiento_automatico(g.contact_id, e.at)) -- lo que descarta solo la automatización al agendar
        and not exists (select 1 from orden_pipeline_log l where l.opp_id = e.opp_id and l.a = e.to_val and l.at between e.at - interval '10 minutes' and e.at + interval '10 minutes')
      order by g.contact_id, coalesce(r.rol, '') = 'intento') z),
    'confirmaron', (select coalesce(jsonb_agg(a.id), '[]') from ghl_appointments a join ghl_contacts k on k.id = a.contact_id
      where not a.deleted and a.start_time >= hoy::timestamp at time zone dash_tz() and a.start_time < (hoy + 1)::timestamp at time zone dash_tz()
        and ('wa-confirmo' = any (coalesce(k.tags, '{}')) or exists (select 1 from ghl_opportunities g join ghl_opportunity_events e on e.opp_id = g.id join ghl_etapas r on r.stage_id = e.stage_id and r.rol = 'confirmada'
          where g.contact_id = a.contact_id and e.at >= a.date_added))),
    'proximas', (select$b$);
  if n = d then raise exception 'refresh_en_vivo'; end if; execute n;
  -- 4) La setter marca si vino o no, sin tocar lo que cargó el closer
  d := pg_get_functiondef('public.com_guardar(text,jsonb)'::regprocedure);
  n := replace(replace(d, $a$if p_tipo in ('llamada', 'agenda', 'revision') then$a$, $b$if p_tipo in ('llamada', 'agenda', 'revision', 'asistencia') then$b$),
    $a$  elsif p_tipo = 'agenda' and$a$, $b$  elsif p_tipo = 'asistencia' and (t or yo = cl or es_setter()) then
    if ini > now() then raise exception 'Esa llamada todavía no empezó'; end if;
    insert into com_llamada_carga (cita_id, contact_id, closer, vino, updated_at, updated_by) values (d ->> 'cita_id', cid, cl, d ->> 'vino', now(), auth.uid())
    on conflict (cita_id) do update set vino = excluded.vino, updated_at = now(), updated_by = auth.uid();
  elsif p_tipo = 'agenda' and$b$);
  if n = d or strpos(n, $a$'asistencia' and$a$) = 0 then raise exception 'com_guardar'; end if; execute n;
  -- 5) Calendario: en el filtro, solo quienes tienen llamadas por venir
  d := pg_get_functiondef('public.control_calendario(date,date,boolean)'::regprocedure);
  n := replace(d, $a$a.start_time > now() - interval '3 days') z$a$, $b$a.start_time > now()) z$b$);
  if n = d then raise exception 'control_calendario'; end if; execute n;
end $m$;

create or replace function public.control_en_vivo(p_recalcular boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare total boolean := vista_total(); c text := my_closer(); s boolean := es_setter(); f en_vivo_foto; ct jsonb; ll jsonb; hoy date; v ghl_vivo_estado;
begin
  if not total and c is null and not s then return null; end if;
  if total or s then c := null; end if; -- dirección y setter: todas; el closer, lo suyo
  if p_recalcular then perform refresh_en_vivo(); end if; -- al cargar una llamada no se espera al minuto siguiente
  select * into f from en_vivo_foto where id = 1;
  select * into v from ghl_vivo_estado where id = 1;
  hoy := (f.j ->> 'dia')::date;
  select coalesce(jsonb_agg(x), '[]') into ct from jsonb_array_elements(f.j -> 'contacto') x where c is null or x ->> 'closer' = c;
  select coalesce(jsonb_agg(case when total or not s then x else x - array['objecion','objecion_cargada','frase','cobrado','minuto_precio','pidio_pago','oferta','oferta_cargada','grabacion'] end), '[]') into ll
    from jsonb_array_elements(f.j -> 'llamadas') x where c is null or x ->> 'closer' = c;
  return jsonb_build_object(
    'rol', case when total then 'manager' when s then 'setter' else 'closer' end, 'ahora', clock_timestamp(), 'foto', f.at, 'dia', hoy,
    'lectura', jsonb_build_object('at', v.at, 'ok', v.ok, 'error', v.detail ->> 'error', 'etapas_nuevas', v.detail -> 'etapas_nuevas'),
    'llamadas', ll,
    'proximas', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(f.j -> 'proximas') x where c is null or x ->> 'closer' = c),
    'tramos', case when total then f.j -> 'tramos'
      when s then (select coalesce(jsonb_agg(jsonb_build_object('tramo', x -> 'tramo', 'clave', 'Total', 'asistio', x -> 'asistio', 'no_vino', x -> 'no_vino', 'sin_resultado', x -> 'sin_resultado', 'por_venir', x -> 'por_venir')), '[]') from jsonb_array_elements(f.j -> 'tramos') x where x ->> 'clave' = 'Total')
      else (select coalesce(jsonb_agg(x || '{"clave":"Total"}'), '[]') from jsonb_array_elements(f.j -> 'tramos') x where x ->> 'clave' = c) end,
    'esperando', (select coalesce(jsonb_agg(x order by x ->> 'entro'), '[]') from jsonb_array_elements(ct) x where x ->> 'estado' = 'esperando' and (x ->> 'llamada')::timestamptz > now()),
    'numeros', (select jsonb_build_object('nuevas', count(*), 'contactadas', count(*) filter (where x ->> 'estado' = 'contactado'), 'en60', count(*) filter (where (x ->> 'contactado')::timestamptz - (x ->> 'entro')::timestamptz <= interval '60 seconds'))
        from jsonb_array_elements(ct) x where ((x ->> 'entro')::timestamptz at time zone dash_tz())::date = hoy and x ->> 'estado' <> 'cancelada')
      || (select jsonb_build_object('triajes', count(*) filter (where (x ->> 'realizado')::boolean), 'intentos', count(*) filter (where not (x ->> 'realizado')::boolean))
        from jsonb_array_elements(coalesce(f.j -> 'triajes', '[]')) x where c is null or x ->> 'closer' = c)
      || (select jsonb_build_object('hoy', count(*), 'confirmadas', count(*) filter (where f.j -> 'confirmaron' ? (x ->> 'id'))) from jsonb_array_elements(ll) x where x ->> 'resultado' <> 'reprogramada'),
    'contacto', (select jsonb_object_agg(k, j) from (
      select d.k, jsonb_build_object('n', count(x), 'mediana', round((percentile_cont(0.5) within group (order by (x ->> 'minutos')::numeric))::numeric, 1)) j
      from (values ('hoy', hoy), ('sem', hoy - 6)) d(k, desde)
      left join jsonb_array_elements(ct) x on x ->> 'estado' = 'contactado' and ((x ->> 'contactado')::timestamptz at time zone dash_tz())::date between d.desde and hoy
      group by d.k) z));
end $$;
select refresh_en_vivo();

-- Al borrar un usuario, GHL deja sus citas sin dueño. Para no perder el historial por closer se conserva el último dueño conocido de quienes salieron el 02-01.
create or replace function public.conservar_closer_de_baja() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.assigned_user_id is null and old.assigned_user_id in ('dKsemMqeHIOxVAChxiJg','4u64JXBtQ4QOZEBQSKaO','wipy7VMEUeRtKU5b6prf','S0qL6SWWplrC9RzTuDuR') then new.assigned_user_id := old.assigned_user_id; end if;
  return new;
end $$;
drop trigger if exists conservar_closer_de_baja on public.ghl_appointments;
create trigger conservar_closer_de_baja before update on public.ghl_appointments for each row execute function public.conservar_closer_de_baja();

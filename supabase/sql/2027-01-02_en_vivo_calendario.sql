-- 02-01-2027 (Agustín y Ale): calendario de closers dentro de «En vivo» (día, semana y mes), como el de GHL.
-- Las citas salen de ghl_appointments, que `ghl-vivo` pone al día cada minuto. El resultado de las llamadas pasadas sale de control_diario_core,
-- la misma cuenta que el resto de Comercial; se guarda por mes y se recalcula solo si alguien mira (mes en curso: 3 min; meses cerrados: 1 h).
-- Las «invalid» (no calificados que cancela el workflow 02) no se muestran: nunca fueron una llamada.
create table if not exists public.en_vivo_mes (mes date primary key, at timestamptz not null, j jsonb not null);
alter table public.en_vivo_mes enable row level security;
revoke all on public.en_vivo_mes from anon, authenticated;

create or replace function public.en_vivo_resultados(p_mes date, p_forzar boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare hoy date := (clock_timestamp() at time zone dash_tz())::date; fin date := least((p_mes + interval '1 month')::date - 1, hoy); r en_vivo_mes; n jsonb;
begin
  if p_mes > hoy then return '[]'; end if;
  select * into r from en_vivo_mes where mes = p_mes;
  if r.mes is not null and ((not p_forzar and r.at > clock_timestamp() - case when p_mes = date_trunc('month', hoy)::date then interval '3 minutes' else interval '1 hour' end)
      or not pg_try_advisory_xact_lock(10128, extract(epoch from p_mes)::int / 86400)) then return r.j; end if;
  n := control_diario_core(fin, null, fin - p_mes) -> 'llamadas';
  insert into en_vivo_mes values (p_mes, clock_timestamp(), n) on conflict (mes) do update set at = excluded.at, j = excluded.j;
  return n;
end $$;

create or replace function public.control_calendario(p_desde date, p_hasta date, p_recalcular boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare total boolean := vista_total(); yo text := my_closer(); res jsonb := '{}'; m date; n int := 0; guardado jsonb; cal text[] := array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'];
begin
  if not total and yo is null then return null; end if; -- dirección ve a todos; el closer, lo suyo
  if total then yo := null; end if;
  if p_hasta < p_desde or p_hasta - p_desde > 45 then raise exception 'Período inválido'; end if;
  -- Del mes más nuevo al más viejo; recalcula a lo sumo uno por pedido (dos al cargar una llamada): cada uno tarda ~3 s y el límite es 8 s
  for m in select generate_series(date_trunc('month', p_desde), date_trunc('month', p_hasta), interval '1 month')::date order by 1 desc loop
    continue when m > (now() at time zone dash_tz())::date;
    select j into guardado from en_vivo_mes where mes = m and (n >= case when p_recalcular then 2 else 1 end
      or not p_recalcular and at > clock_timestamp() - case when m = date_trunc('month', now() at time zone dash_tz())::date then interval '3 minutes' else interval '1 hour' end);
    if guardado is null then guardado := en_vivo_resultados(m, p_recalcular); n := n + 1; end if;
    res := res || coalesce((select jsonb_object_agg(x ->> 'id', x) from jsonb_array_elements(guardado) x), '{}');
  end loop;
  res := res || coalesce((select jsonb_object_agg(x ->> 'id', x) from en_vivo_foto f, jsonb_array_elements(f.j -> 'llamadas') x where f.id = 1), '{}'); -- hoy, al minuto
  return jsonb_build_object('ahora', clock_timestamp(), 'lectura', (select at from ghl_vivo_estado where id = 1),
    'closers', (select coalesce(jsonb_agg(c order by c), '[]') from (
      select distinct coalesce(t.name, u.nombre, 'Sin closer') c from ghl_appointments a
      left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
      where not a.deleted and a.calendar_id = any (cal) and a.status not in ('invalid', 'cancelled') and a.start_time > now() - interval '3 days') z where yo is null or c = yo),
    'citas', (select coalesce(jsonb_agg(to_jsonb(y) order by y.inicio, y.closer), '[]') from (
      select a.id, a.contact_id, coalesce(nullif(k.full_name, ''), k.email_norm, 'Sin nombre') nombre, a.start_time inicio, coalesce(t.name, u.nombre, 'Sin closer') closer,
        income_answer(k.custom_fields) ingresos, k.nicho, o.stage_name etapa,
        case when a.status = 'cancelled' or a.id in (select v.id from v_citas_canceladas_etapa v) then 'cancelada'
             when res ? a.id and a.start_time <= now() then res -> a.id ->> 'resultado'
             when a.start_time > now() then 'por_venir' when a.status = 'showed' then 'asistio' when a.status = 'noshow' then 'no_vino'
             when a.start_time > now() - interval '1 hour' then 'en_curso' else 'sin_resultado' end estado,
        case when e.rol = 'confirmada' then 'equipo' when 'wa-confirmo' = any (coalesce(k.tags, '{}')) then 'whatsapp' end confirmo,
        is_10k_plus(k.custom_fields) and not ecommerce_bajo_50k(k.custom_fields, a.date_added) califica,
        case when a.start_time <= now() then res -> a.id end llamada
      from ghl_appointments a
      join (select c.*, nullif(split_part(split_part(coalesce(c.custom_fields -> 'Zx82M03hxVfg98NtIvGD' ->> 0, c.custom_fields ->> 'Zx82M03hxVfg98NtIvGD'), ' (', 1), ' / mi negocio', 1), '') nicho from ghl_contacts c) k on k.id = a.contact_id
      left join comercial_team t on t.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
      left join lateral (select g.stage_id, g.stage_name from ghl_opportunities g where g.contact_id = a.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' order by g.created_at desc limit 1) o on true
      left join ghl_etapas e on e.stage_id = o.stage_id
      where not a.deleted and a.calendar_id = any (cal) and a.status <> 'invalid'
        and a.start_time >= p_desde::timestamp at time zone dash_tz() and a.start_time < (p_hasta + 1)::timestamp at time zone dash_tz()) y
      where yo is null or y.closer = yo));
end $$;
revoke all on function public.en_vivo_resultados(date, boolean), public.control_calendario(date, date, boolean) from public, anon, authenticated;
grant execute on function public.control_calendario(date, date, boolean) to authenticated, service_role;
grant execute on function public.en_vivo_resultados(date, boolean) to service_role;

-- «Próximas»: confirmada es la que pasó Laura a «Llamada Confirmada» o la que el lead confirmó por WhatsApp (antes solo la primera)
do $m$
declare d text := pg_get_functiondef('public.refresh_en_vivo()'::regprocedure); n text;
begin
  n := replace(d, $a$and g.status = 'open' and e.rol = 'confirmada') confirmada$a$, $b$and g.status = 'open' and e.rol = 'confirmada') or 'wa-confirmo' = any (coalesce(k.tags, '{}')) confirmada$b$);
  if n = d then raise exception 'refresh_en_vivo: confirmada'; end if;
  execute n;
end $m$;

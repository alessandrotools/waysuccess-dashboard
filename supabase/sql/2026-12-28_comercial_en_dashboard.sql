-- 28-12-2026 (Agustín): todo el control comercial vive en el dashboard; no más planillas.
-- Tablas de carga (closer, Laura, manager) + control_diario por rol: Agustín ve todo; el closer, solo lo suyo; Laura, las agendas.
-- Lo cargado acá manda sobre GHL y sobre la planilla vieja (muerta desde el 23-12). No escribe en GHL.
create table if not exists public.com_llamada_carga (
  cita_id text primary key, contact_id text, closer text, vino text check (vino in ('asistio','no_vino','reprogramada')),
  minuto_precio int check (minuto_precio between 0 and 300), oferta boolean, pidio_pago boolean, objecion text, frase text, proxima date,
  cobrado numeric check (cobrado >= 0), grabacion text check (grabacion is null or grabacion ~* '^https://'), updated_at timestamptz not null default now(), updated_by uuid);
create table if not exists public.com_agenda_carga (
  cita_id text primary key, contact_id text, minutos int check (minutos >= 0), confirmo boolean, decide text, nota text, updated_at timestamptz not null default now(), updated_by uuid);
create table if not exists public.com_revision (
  cita_id text primary key, contact_id text, closer text, nombre text, llamada_at timestamptz, momentos jsonb not null default '[]', minuto text, dijo text, correcta text,
  hizo_bien text, promesa_de_mas boolean, practicado boolean not null default false, para_dia date, updated_at timestamptz not null default now(), updated_by uuid);
create table if not exists public.com_uno_a_uno (
  persona text, semana date, numero text, conducta text, compromiso text, vence date, compromiso_agus text, cumplido boolean, updated_at timestamptz not null default now(), updated_by uuid,
  primary key (persona, semana));
create table if not exists public.com_candidatos (
  id bigint generated always as identity primary key, nombre text not null, puesto text, etapa text, entrevista date, cierra text, ultima_perdida text, coacheable int check (coacheable between 0 and 2),
  decision text, updated_at timestamptz not null default now(), updated_by uuid);
create table if not exists public.com_metas (mes date primary key, meta_usd numeric not null, precio numeric not null, clientes int not null, agendas int not null, asistencia numeric not null, oferta numeric not null, cierre_min numeric not null, cierre_plan numeric not null);
insert into public.com_metas values ('2027-01-01', 300000, 22500, 14, 109, 0.70, 0.90, 0.15, 0.20) on conflict do nothing;
do $$ declare t text; begin
  foreach t in array array['com_llamada_carga','com_agenda_carga','com_revision','com_uno_a_uno','com_candidatos','com_metas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop; end $$;

create or replace function public.control_diario_core(p_dia date, p_closer text default null, p_dias int default 0)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
with cx as materialized (select id from v_citas_canceladas_etapa),
citas as materialized (
  select a.id, a.contact_id, a.start_time ini, a.date_added creada, a.status, a.assigned_user_id,
         (a.start_time at time zone dash_tz())::date dia, (a.date_added at time zone dash_tz())::date dia_creada,
         c.full_name, c.custom_fields cf, coalesce(c.email_norm, '') em,
         dash_persona(c.email_norm, c.phone_norm, c.id) p,
         a.status in ('cancelled', 'invalid') or a.id in (select id from cx) cancelada
  from ghl_appointments a join ghl_contacts c on c.id = a.contact_id
  where not a.deleted and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'])
    and (a.start_time >= (p_dia - 45)::timestamp at time zone dash_tz() or a.date_added >= (p_dia - 14)::timestamp at time zone dash_tz())
    and is_10k_plus(c.custom_fields) and not ecommerce_bajo_50k(c.custom_fields, a.date_added)
),
seq as materialized (
  select q.*, lead(q.ini) over w sig, lead(q.creada) over w sig_creada,
         q.ini = max(q.ini) filter (where q.ini <= now()) over (partition by q.p) ultima
  from citas q where not q.cancelada window w as (partition by q.p order by q.ini)
),
per as materialized (select distinct p, contact_id from citas),
ops as materialized (
  select distinct on (per.p) per.p, g.id, g.stage_name etapa, g.status, g.cf, g.last_stage_change_at, coalesce(g.monetary_value, 0) valor
  from per join ghl_opportunities g on g.contact_id = per.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh'
  order by per.p, g.created_at desc
),
ev as materialized (
  select per.p, e.at, e.to_val from per
  join ghl_opportunities g on g.contact_id = per.contact_id and g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh'
  join ghl_opportunity_events e on e.opp_id = g.id and e.kind = 'stage'
),
hoja as materialized (
  select per.p, s.call_date, s.estado_llamada, s.oferta_hecha, s.objeciones
  from per join sheet_calls s on s.contact_id = per.contact_id where s.call_date >= p_dia - 45
),
base as (
  select s.*, o.id opp_id, o.etapa, o.status ost, o.cf ocf, o.valor, h.estado_llamada h_est, h.oferta_hecha h_of, h.objeciones h_obj,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini - interval '30 minutes' and (s.sig is null or ev.at < s.sig - interval '30 minutes')
              and ev.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)') ev_vino,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini - interval '30 minutes' and (s.sig is null or ev.at < s.sig - interval '30 minutes')
              and ev.to_val ~ '(P3|P5|Reserva|Cerrado)') ev_of,
    exists (select 1 from ev where ev.p = s.p and ev.at >= s.ini and (s.sig is null or ev.at < s.sig) and ev.to_val = 'No Show') ev_no,
    s.ultima and coalesce(o.last_stage_change_at >= s.ini - interval '30 minutes', false) campo_vale,
    k.vino k_vino, k.oferta k_of, k.minuto_precio, k.pidio_pago, k.objecion k_obj, k.frase, k.proxima k_px, k.cobrado k_cobrado, k.grabacion, k.updated_at k_at
  from seq s left join ops o on o.p = s.p left join com_llamada_carga k on k.cita_id = s.id
  left join lateral (select * from hoja h where h.p = s.p and h.call_date = s.dia
                     order by (h.estado_llamada = 'Asistió') desc nulls last, (h.estado_llamada is not null) desc limit 1) h on true
),
res as (
  select b.*, case
      when k_vino is not null then k_vino
      when ini > now() then 'por_venir'
      when status = 'showed' or ev_vino or h_est = 'Asistió' or (campo_vale and ocf ->> 'Vp3rYUo47OzLrgxol7yP' = 'Si') then 'asistio'
      when status = 'noshow' or ev_no or h_est = 'No show' then 'no_vino'
      when h_est in ('Reagendó', 'Canceló') or sig_creada <= ini or (sig at time zone dash_tz())::date = dia then 'reprogramada'
      when ini > now() - interval '1 hour' then 'en_curso'
      else 'sin_resultado' end resultado
  from base b
),
ll as materialized (
  select r.*,
    case when resultado <> 'asistio' then null when k_of is not null then k_of
         when ev_of or coalesce(h_of, false) or (campo_vale and ocf ->> 'H3JJfIUflRDFxE0vnllM' = 'Si') then true
         when h_est = 'Asistió' or (campo_vale and ocf ->> 'H3JJfIUflRDFxE0vnllM' = 'No') then false end oferta,
    resultado = 'asistio' and ultima and ost = 'won' cerro,
    coalesce(t.name, u.nombre, 'Sin closer') closer,
    case when ocf ->> '50leQ4Rh4kKu08aQOcRQ' ilike 'DFY%' then 'DFY' when ocf ->> '50leQ4Rh4kKu08aQOcRQ' ilike 'JessiK%' then 'JessiK'
         when is_jessik(cf) then 'JessiK' else 'DFY' end producto,
    (select min(x.ini) from seq x where x.p = r.p and x.ini > now()) proxima,
    coalesce(k_px, case when ost = 'open' then nullif(ocf ->> 'cZQznvJEZOmObwid7Lgs', '')::date end) seguimiento,
    coalesce(k_obj, (select string_agg(v, ', ') from unnest(h_obj) v), ocf ->> 'Jd2qCnJz54LxGP5HPlCS', ocf ->> 'I1YDC7yUCv8z7eTWJQIl', ocf ->> 'Tps3Qa5SUKABPs5Nks3f') objecion
  from res r left join comercial_team t on t.ghl_user_id = r.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = r.assigned_user_id
),
ll2 as materialized (
  select ll.*, resultado = 'asistio' and ultima and not cerro and coalesce(ost, 'open') = 'open' and coalesce(etapa, '') !~ '^P1'
         and proxima is null and (seguimiento is null or seguimiento < (now() at time zone dash_tz())::date) sin_fecha
  from ll where p_closer is null or closer = p_closer
),
agg as (
  select g.tramo, g.clave,
    count(*) filter (where resultado in ('asistio', 'no_vino', 'sin_resultado')) citas,
    count(*) filter (where resultado = 'asistio') asistio, count(*) filter (where resultado = 'no_vino') no_vino,
    count(*) filter (where resultado = 'sin_resultado') sin_resultado, count(*) filter (where resultado in ('por_venir', 'en_curso')) por_venir,
    count(*) filter (where oferta) oferta, count(*) filter (where resultado = 'asistio' and oferta is null) oferta_sin_dato,
    count(*) filter (where cerro) cierres, count(*) filter (where sin_fecha) sin_fecha,
    count(*) filter (where resultado = 'asistio' and pidio_pago) pidio_pago, count(*) filter (where resultado = 'asistio' and pidio_pago is null) pago_sin_dato
  from ll2 cross join lateral (values ('dia', closer, dia = p_dia), ('dia', 'Total', dia = p_dia), ('sem', closer, dia between p_dia - 6 and p_dia),
        ('sem', 'Total', dia between p_dia - 6 and p_dia), ('serie', dia::text, dia between p_dia - 13 and p_dia),
        ('sem_ant', closer, dia between p_dia - 13 and p_dia - 7), ('sem_ant', 'Total', dia between p_dia - 13 and p_dia - 7),
        ('mes', closer, producto = 'DFY' and dia between date_trunc('month', p_dia)::date and p_dia), ('mes', 'Total', producto = 'DFY' and dia between date_trunc('month', p_dia)::date and p_dia)) g(tramo, clave, ok)
  where g.ok group by 1, 2
),
nuevas as (
  select * from (select n.*, coalesce(t.name, u.nombre, 'Sin closer') closer, coalesce(g.minutos, v.minutos) minutos, v.setter, g.confirmo, g.decide, g.nota,
    (select min(ev.at) from ev where ev.p = n.p and ev.at >= n.creada - interval '5 minutes' and ev.to_val in ('Llamada Confirmada', 'Agenda Contactada')) movida
  from citas n left join v_setter_velocidad v on v.cita_id = n.id left join com_agenda_carga g on g.cita_id = n.id
  left join comercial_team t on t.ghl_user_id = n.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = n.assigned_user_id
  where n.dia_creada between p_dia - p_dias and p_dia and n.id in (select appt_id from calificadas_que_cuentan())) z
  where p_closer is null or closer = p_closer
)
select jsonb_build_object(
  'dia', p_dia, 'ahora', now(),
  'sync_ghl', (select max(started_at) from sync_runs where source = 'ghl' and ok), 'sync_hoja', (select max(started_at) from sync_runs where source = 'sheet' and ok),
  'tramos', (select coalesce(jsonb_agg(to_jsonb(agg)), '[]') from agg),
  'llamadas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'inicio', ini, 'closer', closer,
      'producto', producto, 'ingresos', income_answer(cf), 'resultado', resultado, 'oferta', oferta, 'cerro', cerro, 'objecion', objecion, 'etapa', etapa,
      'proxima', proxima, 'seguimiento', seguimiento, 'sin_fecha', sin_fecha, 'minuto_precio', minuto_precio, 'pidio_pago', pidio_pago, 'frase', frase, 'cobrado', k_cobrado, 'grabacion', grabacion, 'cargada', k_at, 'vino_cargado', k_vino, 'oferta_cargada', k_of, 'objecion_cargada', k_obj, 'proxima_cargada', k_px) order by ini), '[]') from ll2 where dia between p_dia - p_dias and p_dia),
  'pendientes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'inicio', ini, 'closer', closer,
      'producto', producto, 'ingresos', income_answer(cf), 'etapa', etapa, 'falta', case when resultado = 'sin_resultado' then 'Resultado' else 'Próxima fecha' end) order by ini desc), '[]')
      from ll2 where dia between p_dia - 13 and p_dia and (resultado = 'sin_resultado' or sin_fecha)),
  'agendas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'contact_id', contact_id, 'nombre', coalesce(nullif(full_name, ''), em), 'creada', creada, 'llamada', ini, 'closer', closer,
      'producto', case when is_jessik(cf) then 'JessiK' else 'DFY' end, 'ingresos', income_answer(cf), 'cancelada', cancelada, 'minutos', minutos, 'setter', setter, 'confirmada', movida, 'confirmo', confirmo, 'decide', decide, 'nota', nota) order by creada), '[]') from nuevas),
  'canceladas', (select count(*) from citas where cancelada and dia = p_dia and p_closer is null),
  'ventas', (select jsonb_build_object('n', count(*), 'vendido', coalesce(sum(valor), 0), 'cobrado', coalesce(sum(cobrado), 0)) from com_opps_snap where status = 'won' and fecha_cierre = p_dia and (p_closer is null or closer = p_closer)),
  'ventas_mes', (select coalesce(jsonb_agg(v), '[]') from (select closer, count(*) n, coalesce(sum(valor), 0) vendido, coalesce(sum(cobrado), 0) cobrado from com_opps_snap
      where status = 'won' and producto = 'DFY' and fecha_cierre between date_trunc('month', p_dia)::date and p_dia and (p_closer is null or closer = p_closer) group by 1) v),
  'agendas_mes', (select count(*) from citas where not cancelada and not is_jessik(cf) and dia_creada between date_trunc('month', p_dia)::date and p_dia and id in (select appt_id from calificadas_que_cuentan()))
)
$function$;
revoke all on function public.control_diario_core(date, text, int) from public, anon, authenticated;
grant execute on function public.control_diario_core(date, text, int) to service_role;

-- Laura no es closer: entra con su usuario y solo ve y carga agendas.
create or replace function public.es_setter() returns boolean language sql stable security definer set search_path to 'public'
as $$ select exists (select 1 from dashboard_members where user_id = auth.uid() and display_name = 'Laura') $$;
revoke all on function public.es_setter() from public, anon; grant execute on function public.es_setter() to authenticated, service_role;

create or replace function public.control_diario(p_dia date) returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare c text := my_closer(); j jsonb;
begin
  if vista_total() then return control_diario_core(p_dia) || jsonb_build_object('rol', 'manager');
  elsif c is not null then return control_diario_core(p_dia, c) || jsonb_build_object('rol', 'closer', 'yo', c);
  elsif es_setter() then
    j := control_diario_core(p_dia);
    return jsonb_build_object('dia', j -> 'dia', 'ahora', j -> 'ahora', 'sync_ghl', j -> 'sync_ghl', 'sync_hoja', j -> 'sync_hoja', 'agendas', j -> 'agendas', 'canceladas', j -> 'canceladas',
      'tramos', '[]'::jsonb, 'llamadas', '[]'::jsonb, 'pendientes', '[]'::jsonb, 'ventas_mes', '[]'::jsonb, 'agendas_mes', 0, 'ventas', jsonb_build_object('n', 0, 'vendido', 0, 'cobrado', 0), 'rol', 'setter', 'yo', 'Laura');
  end if;
  return null;
end $$;
revoke all on function public.control_diario(date) from public, anon;
grant execute on function public.control_diario(date) to authenticated, service_role;

-- Revisión con puntaje, 1 a 1, candidatos y metas. Closer y Laura ven solo lo suyo.
create or replace function public.com_gestion(p_dia date) returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare t boolean := vista_total(); yo text := coalesce(my_closer(), case when es_setter() then 'Laura' end); j jsonb;
begin
  if not t and yo is null then return null; end if;
  if t then j := control_diario_core(p_dia, null, 13); end if;
  return jsonb_build_object(
    'revisiones', (select coalesce(jsonb_agg(to_jsonb(r) - 'updated_by' order by r.llamada_at desc), '[]') from com_revision r where (t or r.closer = yo) and r.llamada_at >= p_dia - 60),
    'uno', (select coalesce(jsonb_agg((to_jsonb(u) - 'updated_by') - case when t then '' else 'compromiso_agus' end order by u.semana desc), '[]') from com_uno_a_uno u where t or u.persona = yo),
    'candidatos', case when t then (select coalesce(jsonb_agg(to_jsonb(c) - 'updated_by' order by c.updated_at desc), '[]') from com_candidatos c) else '[]'::jsonb end,
    'metas', (select to_jsonb(m) from com_metas m where m.mes <= greatest(date_trunc('month', p_dia)::date, date '2027-01-01') order by m.mes desc limit 1),
    'llamadas', coalesce(j -> 'llamadas', '[]'), 'agendas', coalesce(j -> 'agendas', '[]'));
end $$;
revoke all on function public.com_gestion(date) from public, anon; grant execute on function public.com_gestion(date) to authenticated, service_role;

-- Qué trae cada anuncio a la llamada (30 días): para los ganados y perdidos del lunes con marketing.
create or replace function public.com_por_origen(p_dia date, p_dias int default 29) returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not vista_total() then return null; end if;
  return (with l as materialized (
      select x ->> 'contact_id' cid, x ->> 'producto' producto, x ->> 'resultado' r, (x ->> 'oferta')::boolean o, (x ->> 'cerro')::boolean c, x ->> 'objecion' ob
      from jsonb_array_elements(control_diario_core(p_dia, null, least(p_dias, 44)) -> 'llamadas') x),
    a as materialized (select v.contact_id, v.is_paid, m.ad_name from v_contact_attribution v left join meta_ads m on m.ad_id = v.ad_id where v.contact_id in (select cid from l)),
    j as materialized (select l.*, case when a.is_paid then 'Ads' else 'Orgánico y otros' end fuente, case when a.is_paid then coalesce(a.ad_name, 'Anuncio sin identificar') else 'Sin anuncio' end anuncio from l left join a on a.contact_id = l.cid),
    ob as (select fuente, anuncio, trim(s) o, count(*) n from j cross join lateral unnest(string_to_array(j.ob, ', ')) s where r = 'asistio' and not c group by 1, 2, 3),
    obj as (select fuente, anuncio, jsonb_agg(jsonb_build_object('o', o, 'n', n) order by n desc) objeciones from ob group by 1, 2)
    select coalesce(jsonb_agg(to_jsonb(z) || jsonb_build_object('objeciones', (select objeciones from obj where obj.fuente = z.fuente and obj.anuncio = z.anuncio)) order by z.llamadas desc), '[]') from (
      select fuente, anuncio, count(*) filter (where r in ('asistio', 'no_vino', 'sin_resultado')) llamadas, count(*) filter (where r = 'asistio') asistio, count(*) filter (where r = 'no_vino') no_vino,
        count(*) filter (where o) oferta, count(*) filter (where r = 'asistio' and o is null) oferta_sin_dato, count(*) filter (where c) cierres,
        count(*) filter (where producto = 'DFY' and r in ('asistio', 'no_vino', 'sin_resultado')) dfy
      from j group by 1, 2 having count(*) filter (where r in ('asistio', 'no_vino', 'sin_resultado')) > 0) z);
end $$;
revoke all on function public.com_por_origen(date, int) from public, anon; grant execute on function public.com_por_origen(date, int) to authenticated, service_role;

-- Única puerta de escritura. Cada rol escribe solo lo suyo.
create or replace function public.com_guardar(p_tipo text, d jsonb) returns void language plpgsql security definer set search_path to 'public'
as $$
declare t boolean := vista_total(); yo text := my_closer(); cl text; cid text; ini timestamptz; nom text;
begin
  if p_tipo in ('llamada', 'agenda', 'revision') then
    select coalesce(m.name, u.nombre, 'Sin closer'), a.contact_id, a.start_time, c.full_name into cl, cid, ini, nom
    from ghl_appointments a join ghl_contacts c on c.id = a.contact_id left join comercial_team m on m.ghl_user_id = a.assigned_user_id left join closer_usuarios_ghl u on u.ghl_user_id = a.assigned_user_id
    where a.id = d ->> 'cita_id';
    if cid is null then raise exception 'No encuentro esa llamada'; end if;
  end if;
  if p_tipo = 'llamada' and (t or yo = cl) then
    insert into com_llamada_carga values (d ->> 'cita_id', cid, cl, nullif(d ->> 'vino', ''), (d ->> 'minuto_precio')::int, (d ->> 'oferta')::boolean, (d ->> 'pidio_pago')::boolean, nullif(d ->> 'objecion', ''),
      nullif(d ->> 'frase', ''), nullif(d ->> 'proxima', '')::date, (d ->> 'cobrado')::numeric, nullif(d ->> 'grabacion', ''), now(), auth.uid())
    on conflict (cita_id) do update set vino = excluded.vino, minuto_precio = excluded.minuto_precio, oferta = excluded.oferta, pidio_pago = excluded.pidio_pago, objecion = excluded.objecion, frase = excluded.frase,
      proxima = excluded.proxima, cobrado = excluded.cobrado, grabacion = excluded.grabacion, updated_at = now(), updated_by = auth.uid();
  elsif p_tipo = 'agenda' and (t or es_setter()) then
    insert into com_agenda_carga values (d ->> 'cita_id', cid, (d ->> 'minutos')::int, (d ->> 'confirmo')::boolean, nullif(d ->> 'decide', ''), nullif(d ->> 'nota', ''), now(), auth.uid())
    on conflict (cita_id) do update set minutos = excluded.minutos, confirmo = excluded.confirmo, decide = excluded.decide, nota = excluded.nota, updated_at = now(), updated_by = auth.uid();
  elsif p_tipo = 'revision' and t then
    insert into com_revision values (d ->> 'cita_id', cid, cl, nom, ini, coalesce(d -> 'momentos', '[]'), nullif(d ->> 'minuto', ''), nullif(d ->> 'dijo', ''), nullif(d ->> 'correcta', ''), nullif(d ->> 'hizo_bien', ''),
      (d ->> 'promesa_de_mas')::boolean, coalesce((d ->> 'practicado')::boolean, false), nullif(d ->> 'para_dia', '')::date, now(), auth.uid())
    on conflict (cita_id) do update set momentos = excluded.momentos, minuto = excluded.minuto, dijo = excluded.dijo, correcta = excluded.correcta, hizo_bien = excluded.hizo_bien, promesa_de_mas = excluded.promesa_de_mas,
      practicado = excluded.practicado, para_dia = excluded.para_dia, updated_at = now(), updated_by = auth.uid();
  elsif p_tipo = 'uno' and t then
    insert into com_uno_a_uno values (d ->> 'persona', (d ->> 'semana')::date, nullif(d ->> 'numero', ''), nullif(d ->> 'conducta', ''), nullif(d ->> 'compromiso', ''), nullif(d ->> 'vence', '')::date, nullif(d ->> 'compromiso_agus', ''), (d ->> 'cumplido')::boolean, now(), auth.uid())
    on conflict (persona, semana) do update set numero = excluded.numero, conducta = excluded.conducta, compromiso = excluded.compromiso, vence = excluded.vence, compromiso_agus = excluded.compromiso_agus, cumplido = excluded.cumplido, updated_at = now(), updated_by = auth.uid();
  elsif p_tipo = 'candidato' and t then
    if d ->> 'id' is null then
      insert into com_candidatos (nombre, puesto, etapa, entrevista, cierra, ultima_perdida, coacheable, decision, updated_by)
      values (d ->> 'nombre', d ->> 'puesto', d ->> 'etapa', nullif(d ->> 'entrevista', '')::date, nullif(d ->> 'cierra', ''), nullif(d ->> 'ultima_perdida', ''), (d ->> 'coacheable')::int, nullif(d ->> 'decision', ''), auth.uid());
    else
      update com_candidatos set nombre = d ->> 'nombre', puesto = d ->> 'puesto', etapa = d ->> 'etapa', entrevista = nullif(d ->> 'entrevista', '')::date, cierra = nullif(d ->> 'cierra', ''), ultima_perdida = nullif(d ->> 'ultima_perdida', ''),
        coacheable = (d ->> 'coacheable')::int, decision = nullif(d ->> 'decision', ''), updated_at = now(), updated_by = auth.uid() where id = (d ->> 'id')::bigint;
    end if;
  else raise exception 'Sin permiso para cargar esto';
  end if;
end $$;
revoke all on function public.com_guardar(text, jsonb) from public, anon; grant execute on function public.com_guardar(text, jsonb) to authenticated, service_role;

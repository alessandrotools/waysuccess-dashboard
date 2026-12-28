-- 28-12-2026: Carlos, Carmenza, Diana y Natalia salían «sin closer» en Resumen y Equipo (34 de 97 asistencias de diciembre).
-- Sus usuarios de GHL están en closer_usuarios_ghl. Se leen desde las vistas; NO se cargan en comercial_team porque llamada-auto escribe en GHL desde ahí.
do $do$
declare c text := pg_get_viewdef('v_com_calls'::regclass); o text := pg_get_viewdef('v_com_opps'::regclass); c2 text; o2 text;
begin
  c2 := replace(c, 'COALESCE(t.name, o.closer) AS closer', 'COALESCE(t.name, ( SELECT u.nombre FROM closer_usuarios_ghl u WHERE u.ghl_user_id = a.assigned_user_id), o.closer) AS closer');
  o2 := replace(o, 'COALESCE(tc.name, ta.name, tl.name) AS closer', 'COALESCE(tc.name, ta.name, ( SELECT u.nombre FROM closer_usuarios_ghl u WHERE u.ghl_user_id = o.assigned_to), tl.name, ( SELECT u.nombre FROM closer_usuarios_ghl u WHERE u.ghl_user_id = appt.ultimo_closer_id)) AS closer');
  if c2 = c or o2 = o then raise exception 'no se encontró el texto a reemplazar'; end if;
  execute 'create or replace view public.v_com_opps as ' || o2;
  execute 'create or replace view public.v_com_calls as ' || c2;
end $do$;
-- Vuelta atrás: mismo bloque con los replace al revés, comparando sin espacios (Postgres reformatea la subconsulta):
--   v_com_calls → COALESCE(t.name, o.closer) AS closer · v_com_opps → COALESCE(tc.name, ta.name, tl.name) AS closer

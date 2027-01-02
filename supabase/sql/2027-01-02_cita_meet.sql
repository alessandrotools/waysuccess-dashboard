-- Botón «Entrar al Meet» (Agustín, 02-01-2027). Migración cita_meet_0201.
-- ghl_appointments.meet lo escribe ghl-vivo cada minuto con el address de la cita en GHL.
alter table public.ghl_appointments add column if not exists meet text;
-- control_calendario: cada cita devuelve a.meet.
-- control_en_vivo: suma «meets» {cita: enlace} de las llamadas de hoy y las próximas que esa persona puede ver.

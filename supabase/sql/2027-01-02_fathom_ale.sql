-- 02-01-2027 (Agustín): Ale también toma llamadas; en comercial_team figura como owner y no se le podía crear el enlace de Fathom.
-- Migración fathom_ale_y_cron_0201: com_fathom_enlace y com_grabaciones aceptan (role = 'closer' or name = 'Ale').
-- Se borraron los enlaces sin usar de Carlos y Natalia. El cron llamada-auto pasa a cada 5 minutos (la fuente es Fathom).

-- dash_datos: el teléfono sale completo del contacto (com_opps_snap guarda solo los últimos 10 dígitos y cortaba los números de España).
-- 'telefono', coalesce((select gc.phone from ghl_contacts gc where gc.id = op.contact_id), telefono)

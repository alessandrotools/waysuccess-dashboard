-- 02-01-2027: private.refresh_si_cambio() solo miraba cambios de etapa; un cambio de responsable o de fecha de seguimiento no llegaba
-- al dashboard. A la marca se le suma (select extract(epoch from max(updated_at)) from ghl_opportunities).
-- El mismo día se reasignaron 56 seguimientos (Agustín): 4 P5 a Ale y el resto a Luca. Copia: private.respaldo_reasignacion_0201.

-- Al reasignar, 30 llamadas viejas cambiaron de closer: su cita quedó sin usuario en GHL (borrado) y v_com_calls caía en el responsable actual del lead.
-- Migración cita_closer_fijo_0201: tabla cita_closer_fijo (cita_id, closer) con el closer que la tomó; v_com_calls la mira antes que o.closer.
-- Migración cita_closer_fijo_primero_0201: en v_com_calls, cita_closer_fijo manda también sobre el usuario asignado en GHL.

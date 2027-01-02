# Edge Functions (copia de referencia)

El código que corre está desplegado en Supabase (proyecto `iqiyhlcqnxwtdhmmrlsp`). Para ver la versión exacta en producción: Supabase → Edge Functions, o pedirle a Claude `get_edge_function`.

| Función | Qué hace | Quién la llama |
|---|---|---|
| `sync-meta` | Anuncios + métricas diarias por anuncio de la cuenta Waysuccess Ads USA | pg_cron cada 2 h (`7 */2 * * *`) |
| `sync-ghl` | Citas de los 2 calendarios de llamadas, oportunidades del pipeline Closers, contactos con atribución | pg_cron cada 20 min (14 días) + diario 09:15 UTC (120 días) |
| `ghl-vivo` | Lectura rápida para «En vivo» (Comercial): etapas, las 200 oportunidades más nuevas y las citas cercanas. Escribe solo lo que cambió, no borra y no escribe en GHL. Estado en `ghl_vivo_estado`; la pantalla sale de `en_vivo_foto` (`refresh_en_vivo()`). Las etapas se reconocen por ID en `ghl_etapas.rol`: una etapa nueva hay que clasificarla ahí | pg_cron cada minuto (`ghl-vivo` y `en-vivo-foto`) |
| `sheet-ingest` | Recibe la pestaña "Llamadas" de la hoja "WaySucess - Tracker Comercial". Lee las columnas por nombre de encabezado | Apps Script de la hoja, cada 15 min (`apps-script/SyncLlamadas.gs`) |
| `admin-create-user` | Crea usuarios del dashboard o les resetea la contraseña, y los agrega a `dashboard_members`, que es lo que da acceso a los datos | Manual, desde SQL: `select private.call_fn('admin-create-user', '{"email":"…","password":"…"}')` |
| `ghl-scope-check` | Verifica permisos de GHL_PIT_TOKEN (lectura + escritura no-op) y lista los campos de la oportunidad | Manual |
| `check-access` | Verifica que los tokens de Meta y GHL respondan | Manual |
| `ghl-explore` | Exploración de la estructura de GHL | Manual |
| `control-crm` | Bot de Telegram: aviso de cierre de día (`control_cierre_aviso()`) y detalle por persona al escribirle un nombre (`control_cierre_persona()`). Acciones: `enviar`, `ver`, `webhook`, `responder` | pg_cron 21:00 ART (`0 0 * * *` UTC) + webhook de Telegram (miembros por invitación: `/invitar`, `/equipo`, `/quitar`) |
| `ig-comentarios` | Lee los comentarios (y respuestas) de posts, carruseles y reels de los últimos 21 días → `org_comentarios`; después `org_recuperar_atribucion()` (capa `org_atribucion_recuperada`: crédito por comentario para contactos que entraron por link genérico de ManyChat antes del 27-11). Solo lectura de Meta, con reintentos y freno al 85 % de uso. Body opcional `{"dias":90,"max_llamadas":1200}` para rellenar | pg_cron `41 * * * *` |
| `fathom-llamadas` | Recibe cada llamada grabada con Fathom (video + transcripción), ubica al lead y su cita y la guarda en `fathom_calls`. También conecta la cuenta de cada closer desde su enlace personal. No escribe en GHL, no usa IA | Webhook de Fathom (firma por closer en `fathom_webhooks`) + página `/#fathom=…` |
| `llamada-auto` | Carga el CRM solo después de cada llamada grabada con Fathom: asistió, oferta, resultado, motivo, próxima llamada, resumen y nota; mueve a P5/P3/P1 si seguía en una etapa previa. No pisa lo cargado por una persona, no toca Intento de Triaje, No Show, Reserva ni Cerrado. Usa la API de Claude | pg_cron cada 5 min |
| `seguimientos` | Crear y editar la lista P5 / P3 / P1 desde el dashboard (pestaña Seguimientos, también dentro de GHL). Valida la sesión y que cada closer toque solo lo suyo | Pestaña Seguimientos |
| `crear-clave` | Alta de un closer sin que nadie conozca su contraseña: crea el usuario con rol closer y su enlace personal (7 días, un uso), donde la persona la elige | `invitar`: desde SQL, `select private.call_fn('crear-clave', '{"accion":"invitar","email":"…","nombre":"…","token_hash":"sha256 del token"}')`; el resto, la página `/#clave=…` |
| `check-attribution` | Desactivada (410) | — |

Autenticación: todas excepto `sheet-ingest`, `fathom-llamadas` (firma de Fathom o enlace personal) y la página de `crear-clave` (enlace personal) exigen el header `x-sync-key`, que vive en Vault (`sync_key`) y solo se usa desde `private.call_fn()`. `sheet-ingest` exige `x-sheet-key` (Vault `sheet_key`).

Secretos de las funciones (Supabase → Edge Functions → Secrets): `META_SYSTEM_TOKEN`, `GHL_PIT_TOKEN`, `GHL_LOCATION_ID`, `TELEGRAM_BOT_TOKEN`.

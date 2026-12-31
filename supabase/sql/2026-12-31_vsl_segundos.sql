-- 31-12-2026 (Agustín): en qué minuto se van del VSL. Una fila por persona con los segundos vistos con sonido.
create table if not exists public.landing_vsl (
  sid text primary key, lp text not null check (lp in ('larga','vsl')), ab boolean not null default false, host text, movil boolean,
  utms jsonb not null default '{}'::jsonb, segundos int not null, duracion int not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.landing_vsl enable row level security;
revoke all on public.landing_vsl from anon, authenticated;
create index if not exists landing_vsl_created_idx on public.landing_vsl (created_at);

create or replace function public.landing_evento(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  if coalesce(p->>'lp','') not in ('larga','vsl') or length(coalesce(p->>'sid','')) not between 8 and 60 or length(p::text) > 4000 then return; end if;
  if p->>'evento' = 'vsl' then
    if coalesce(p->>'segundos','') !~ '^\d{1,4}$' or coalesce(p->>'duracion','') !~ '^\d{2,4}$' then return; end if;
    insert into landing_vsl as v (sid, lp, ab, host, movil, utms, segundos, duracion)
    values (p->>'sid', p->>'lp', coalesce((p->>'ab') = 'true', false), left(p->>'host',80), (p->>'movil') = 'true',
            case when jsonb_typeof(p->'utms') = 'object' then p->'utms' else '{}'::jsonb end, least((p->>'segundos')::int, (p->>'duracion')::int), (p->>'duracion')::int)
    on conflict (sid) do update set segundos = greatest(v.segundos, excluded.segundos), duracion = excluded.duracion, updated_at = now();
    return;
  end if;
  if coalesce(p->>'evento','') not in ('visita','play','mitad','boton','calendario','agendo') then return; end if;
  insert into landing_eventos (sid, evento, lp, ab, host, path, movil, utms)
  values (p->>'sid', p->>'evento', p->>'lp', coalesce((p->>'ab') = 'true', false), left(p->>'host',80), left(p->>'path',120),
          (p->>'movil') = 'true', case when jsonb_typeof(p->'utms') = 'object' then p->'utms' else '{}'::jsonb end)
  on conflict (sid, evento) do nothing;
end $f$;

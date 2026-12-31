-- 31-12-2026 (Agustín): enlace personal para que cada closer cree su contraseña del dashboard (función crear-clave).
-- Solo se guarda el hash del enlace. Sin acceso desde la página: la lee y escribe únicamente la función.
create table if not exists public.dashboard_invitaciones (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,
  vence_at timestamptz not null,
  usado_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.dashboard_invitaciones enable row level security;
revoke all on public.dashboard_invitaciones from anon, authenticated;

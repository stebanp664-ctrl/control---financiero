-- Mi Control Financiero — estructura de la base de datos en Supabase.
-- Ejecuta este archivo una sola vez en: Supabase → SQL Editor → New query → Run.

create table if not exists public.movimientos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo        text not null check (tipo in ('ingreso', 'egreso')),
  fecha       date not null,
  descripcion text not null check (char_length(descripcion) between 1 and 140),
  categoria   text not null check (char_length(categoria) between 1 and 60),
  metodo      text not null check (char_length(metodo) between 1 and 60),
  monto       bigint not null check (monto > 0),          -- pesos colombianos, sin decimales
  creado      timestamptz not null default now(),
  editado     timestamptz
);

comment on table public.movimientos is 'Mi Control Financiero: ingresos y egresos en COP de cada usuario';

create index if not exists movimientos_user_fecha_idx on public.movimientos (user_id, fecha desc);

-- Seguridad: cada usuario solo puede ver y modificar sus propios movimientos.
alter table public.movimientos enable row level security;

drop policy if exists "ver mis movimientos"      on public.movimientos;
drop policy if exists "crear mis movimientos"    on public.movimientos;
drop policy if exists "editar mis movimientos"   on public.movimientos;
drop policy if exists "eliminar mis movimientos" on public.movimientos;

create policy "ver mis movimientos" on public.movimientos
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "crear mis movimientos" on public.movimientos
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "editar mis movimientos" on public.movimientos
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "eliminar mis movimientos" on public.movimientos
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Los visitantes sin sesión no tienen ningún acceso a la tabla.
revoke all on public.movimientos from anon;

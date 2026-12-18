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

-- ---------------------------------------------------------------------------
-- Recordatorios de pagos y deudas (sección "Pagos" de la app).
create table if not exists public.recordatorios (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  titulo      text not null check (char_length(titulo) between 1 and 120),
  monto       bigint check (monto is null or monto > 0),
  fecha       date not null,
  hora        time not null default '09:00',
  aviso_min   integer not null default 0 check (aviso_min between 0 and 20160),  -- minutos de anticipación
  repetir     text not null default 'no' check (repetir in ('no', 'mensual')),
  notas       text check (notas is null or char_length(notas) <= 1000),
  pagado      boolean not null default false,
  ultimo_pago date,
  creado      timestamptz not null default now(),
  editado     timestamptz
);
comment on table public.recordatorios is 'Mi Control Financiero: recordatorios de pagos y deudas de cada usuario';
create index if not exists recordatorios_user_fecha_idx on public.recordatorios (user_id, pagado, fecha);

alter table public.recordatorios enable row level security;
drop policy if exists "ver mis recordatorios"      on public.recordatorios;
drop policy if exists "crear mis recordatorios"    on public.recordatorios;
drop policy if exists "editar mis recordatorios"   on public.recordatorios;
drop policy if exists "eliminar mis recordatorios" on public.recordatorios;
create policy "ver mis recordatorios" on public.recordatorios
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "crear mis recordatorios" on public.recordatorios
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "editar mis recordatorios" on public.recordatorios
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "eliminar mis recordatorios" on public.recordatorios
  for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.recordatorios from anon;

-- Fiados (personas que me deben) en la misma tabla de recordatorios.
alter table public.recordatorios
  add column if not exists tipo     text   not null default 'pagar' check (tipo in ('pagar', 'cobrar')),
  add column if not exists persona  text   check (persona is null or char_length(persona) <= 80),
  add column if not exists telefono text   check (telefono is null or char_length(telefono) <= 20),
  add column if not exists abonado  bigint not null default 0 check (abonado >= 0);
drop index if exists recordatorios_user_fecha_idx;
create index if not exists recordatorios_user_tipo_fecha_idx on public.recordatorios (user_id, tipo, pagado, fecha);

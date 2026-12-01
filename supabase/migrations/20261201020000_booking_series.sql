-- Séries de agendamentos: almoço/pausas e horário fixo de clientes fiéis.
create table if not exists public.booking_series (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pause', 'client')),
  label text,
  professional_name text,
  client_name text,
  client_phone text,
  services jsonb not null default '[]'::jsonb,
  time_slot integer not null check (time_slot between 0 and 1439),
  duration integer not null check (duration between 10 and 720),
  recurrence text not null check (recurrence in ('once', 'daily', 'weekly', 'biweekly', 'monthly')),
  start_date text not null,
  end_date text,
  generated_until text,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

alter table public.booking_series enable row level security;

drop policy if exists team_manage_booking_series on public.booking_series;
create policy team_manage_booking_series on public.booking_series
  for all to authenticated
  using (public.is_team_member())
  with check (public.is_team_member());

alter table public.bookings add column if not exists series_id uuid references public.booking_series(id) on delete set null;
create index if not exists bookings_series_id_idx on public.bookings (series_id) where series_id is not null;
create index if not exists booking_series_active_idx on public.booking_series (active) where active;

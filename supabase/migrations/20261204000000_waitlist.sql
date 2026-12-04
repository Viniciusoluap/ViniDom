-- Lista de espera ("agenda paralela"): clientes que pediram encaixe num dia sem horário.
-- Quando um agendamento é cancelado ou marcado como "Faltou", a vaga entra na fila de vagas
-- (gatilho no banco, vale para Vicky, painel e qualquer outro caminho) e o sistema oferece a vaga,
-- um cliente por vez, por ordem de chegada; o cliente responde SIM e o horário é agendado.

create table if not exists public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  phone_digits text not null,
  client_name text not null,
  chat_jid text,
  date_key text not null check (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  services jsonb not null check (jsonb_typeof(services) = 'array' and jsonb_array_length(services) > 0),
  professional_name text,
  notes text,
  status text not null default 'waiting' check (status in ('waiting', 'offered', 'booked', 'cancelled', 'expired')),
  booking_id uuid references public.bookings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists waitlist_entries_date_idx on public.waitlist_entries (date_key, status, created_at);
create index if not exists waitlist_entries_phone_idx on public.waitlist_entries (phone_digits, status);

create table if not exists public.waitlist_openings (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete set null,
  date_key text not null,
  time_slot integer not null,
  duration integer not null,
  professional_name text,
  client_name text,
  reason text not null check (reason in ('cancelled', 'no_show')),
  status text not null default 'pending' check (status in ('pending', 'offering', 'filled', 'exhausted', 'skipped')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists waitlist_openings_status_idx on public.waitlist_openings (status, date_key);

create table if not exists public.waitlist_offers (
  id uuid primary key default gen_random_uuid(),
  opening_id uuid not null references public.waitlist_openings(id) on delete cascade,
  entry_id uuid not null references public.waitlist_entries(id) on delete cascade,
  date_key text not null,
  time_slot integer not null,
  professional_name text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'failed')),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  booking_id uuid references public.bookings(id) on delete set null
);
create index if not exists waitlist_offers_status_idx on public.waitlist_offers (status, expires_at);
create unique index if not exists waitlist_offers_one_pending_per_opening on public.waitlist_offers (opening_id) where status = 'pending';

alter table public.waitlist_entries enable row level security;
alter table public.waitlist_openings enable row level security;
alter table public.waitlist_offers enable row level security;

drop policy if exists waitlist_entries_team_read on public.waitlist_entries;
create policy waitlist_entries_team_read on public.waitlist_entries for select to authenticated using (public.is_team_member());
drop policy if exists waitlist_openings_team_read on public.waitlist_openings;
create policy waitlist_openings_team_read on public.waitlist_openings for select to authenticated using (public.is_team_member());
drop policy if exists waitlist_offers_team_read on public.waitlist_offers;
create policy waitlist_offers_team_read on public.waitlist_offers for select to authenticated using (public.is_team_member());

-- Gatilho: agendamento de cliente (não pausa) de hoje em diante que passa a cancelado/faltou vira vaga.
create or replace function public.waitlist_capture_opening()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.status in ('cancelled', 'no_show')
     and coalesce(old.status, '') not in ('cancelled', 'no_show')
     and coalesce(trim(new.client_phone), '') <> ''
     and new.date_key >= to_char(now() at time zone 'America/Fortaleza', 'YYYY-MM-DD') then
    insert into public.waitlist_openings (booking_id, date_key, time_slot, duration, professional_name, client_name, reason)
    values (new.id, new.date_key, new.time_slot,
      coalesce(new.operational_duration, case when new.total_duration = 90 then 120 else new.total_duration end),
      new.professional_name, new.client_name, new.status);
  end if;
  return new;
end;
$function$;

drop trigger if exists bookings_waitlist_opening on public.bookings;
create trigger bookings_waitlist_opening
  after update of status on public.bookings
  for each row execute function public.waitlist_capture_opening();

revoke all on function public.waitlist_capture_opening() from public, anon, authenticated;

-- "Faltou" libera o horário: as checagens de conflito passam a ignorar no_show, como já ignoravam cancelados.
CREATE OR REPLACE FUNCTION public.create_public_booking_v2(p_id uuid, p_services jsonb, p_date text, p_date_key text, p_time_slot integer, p_total_duration integer, p_operational_duration integer, p_total_price integer, p_client_name text, p_client_phone text, p_client_email text DEFAULT NULL::text, p_client_notes text DEFAULT NULL::text, p_client_birthdate date DEFAULT NULL::date, p_professional_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  inserted_id uuid;
  buffer_minutes constant integer := 10;
begin
  if p_id is null or p_services is null or jsonb_typeof(p_services) <> 'array' or jsonb_array_length(p_services) = 0
     or p_date_key !~ '^\d{4}-\d{2}-\d{2}$' or p_time_slot < 0 or p_time_slot > 1439
     or p_total_duration < 15 or p_total_duration > 720 or p_operational_duration < 15 or p_operational_duration > 720
     or p_total_price < 0 or p_client_name is null or length(trim(p_client_name)) < 2
     or p_client_phone is null or p_client_phone !~ '^[0-9()+ .-]{8,20}$' then
    raise exception 'Dados de agendamento inválidos' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_date_key, 0));
  if exists (
    select 1 from public.bookings b
    where b.date_key = p_date_key and b.status not in ('cancelled', 'no_show')
      and p_time_slot < b.time_slot + coalesce(b.operational_duration, case when b.total_duration = 90 then 120 else b.total_duration end) + buffer_minutes
      and b.time_slot < p_time_slot + p_operational_duration + buffer_minutes
  ) then
    raise exception 'Horário indisponível' using errcode = '23P01';
  end if;
  insert into public.bookings (id, services, date, date_key, time_slot, total_duration, operational_duration, total_price,
    client_name, client_phone, client_email, client_notes, client_birthdate, professional_name, status, calendar_sync_status, updated_at)
  values (p_id, p_services, p_date, p_date_key, p_time_slot, p_total_duration, p_operational_duration, p_total_price,
    trim(p_client_name), trim(p_client_phone), nullif(trim(p_client_email), ''), nullif(trim(p_client_notes), ''),
    p_client_birthdate, nullif(trim(p_professional_name), ''), 'confirmed', 'pending', now())
  returning id into inserted_id;
  return inserted_id;
end;
$function$;

create or replace function public.create_team_booking(
  p_id uuid, p_services jsonb, p_date text, p_date_key text, p_time_slot integer,
  p_total_duration integer, p_operational_duration integer, p_total_price integer,
  p_client_name text, p_client_phone text, p_client_email text default null,
  p_client_notes text default null, p_client_birthdate date default null, p_professional_name text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  inserted_id uuid;
  buffer_minutes constant integer := 10;
begin
  if p_id is null or p_services is null or jsonb_typeof(p_services) <> 'array' or jsonb_array_length(p_services) = 0
     or p_date_key !~ '^\d{4}-\d{2}-\d{2}$' or p_time_slot < 540 or p_time_slot + p_operational_duration > 1140
     or p_total_duration < 15 or p_total_duration > 720 or p_operational_duration < 15 or p_operational_duration > 720
     or p_total_price < 0 or p_client_name is null or length(trim(p_client_name)) < 2
     or p_client_phone is null or p_client_phone !~ '^[0-9()+ .-]{8,20}$'
     or p_professional_name is null or length(trim(p_professional_name)) = 0 then
    raise exception 'Dados de agendamento inválidos' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_date_key, 0));
  if exists (
    select 1 from public.bookings b
    where b.date_key = p_date_key and b.status not in ('cancelled', 'no_show')
      and (b.professional_name is null or b.professional_name = trim(p_professional_name))
      and p_time_slot < b.time_slot + coalesce(b.operational_duration, case when b.total_duration = 90 then 120 else b.total_duration end) + buffer_minutes
      and b.time_slot < p_time_slot + p_operational_duration + buffer_minutes
  ) then
    raise exception 'Horário indisponível para este profissional' using errcode = '23P01';
  end if;
  insert into public.bookings (id, services, date, date_key, time_slot, total_duration, operational_duration, total_price,
    client_name, client_phone, client_email, client_notes, client_birthdate, professional_name, status, calendar_sync_status, updated_at)
  values (p_id, p_services, p_date, p_date_key, p_time_slot, p_total_duration, p_operational_duration, p_total_price,
    trim(p_client_name), trim(p_client_phone), nullif(trim(p_client_email), ''), nullif(trim(p_client_notes), ''),
    p_client_birthdate, trim(p_professional_name), 'confirmed', 'pending', now())
  returning id into inserted_id;
  return inserted_id;
end;
$function$;

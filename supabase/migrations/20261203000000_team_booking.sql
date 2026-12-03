-- Agendamento manual da equipe: confere conflito só na agenda do profissional escolhido
-- (bloqueios sem profissional valem para todos), com 10 min de intervalo, dentro de 9h–19h.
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
    where b.date_key = p_date_key and b.status <> 'cancelled'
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

revoke all on function public.create_team_booking(uuid, jsonb, text, text, integer, integer, integer, integer, text, text, text, text, date, text) from public, anon, authenticated;
grant execute on function public.create_team_booking(uuid, jsonb, text, text, integer, integer, integer, integer, text, text, text, text, date, text) to service_role;

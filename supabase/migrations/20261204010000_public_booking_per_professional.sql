-- A1: o site e a Vicky conferem conflito só na agenda do profissional escolhido
-- (bloqueios sem profissional valem para todos). Sem profissional, continua valendo o salão todo.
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
      and (p_professional_name is null or length(trim(p_professional_name)) = 0
           or b.professional_name is null or b.professional_name = trim(p_professional_name))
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

-- A3: "Editar Serviços" passa pelo servidor com a mesma checagem de conflito do agendamento da equipe:
-- agenda do mesmo profissional (bloqueios sem profissional valem para todos), 10 min de intervalo,
-- ignorando a própria reserva, e sem passar das 19h.
create or replace function public.update_booking_services(
  p_id uuid, p_services jsonb, p_total_duration integer, p_operational_duration integer, p_total_price integer)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  b public.bookings%rowtype;
  buffer_minutes constant integer := 10;
begin
  if p_services is null or jsonb_typeof(p_services) <> 'array' or jsonb_array_length(p_services) = 0
     or p_operational_duration < 10 or p_operational_duration > 720 or p_total_duration < 10 or p_total_price < 0 then
    raise exception 'Dados inválidos' using errcode = '22023';
  end if;
  select * into b from public.bookings where id = p_id;
  if not found then raise exception 'Agendamento não encontrado' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended(b.date_key, 0));
  if b.time_slot >= 540 and b.time_slot + p_operational_duration > 1140 then
    raise exception 'Com esses serviços o atendimento passa das 19h' using errcode = '23P01';
  end if;
  if exists (
    select 1 from public.bookings o
    where o.date_key = b.date_key and o.id <> b.id and o.status not in ('cancelled', 'no_show')
      and (b.professional_name is null or o.professional_name is null or o.professional_name = b.professional_name)
      and b.time_slot < o.time_slot + coalesce(o.operational_duration, case when o.total_duration = 90 then 120 else o.total_duration end) + buffer_minutes
      and o.time_slot < b.time_slot + p_operational_duration + buffer_minutes
  ) then
    raise exception 'Com esses serviços o atendimento encosta no próximo cliente' using errcode = '23P01';
  end if;
  update public.bookings set services = p_services, total_duration = p_total_duration,
    operational_duration = p_operational_duration, total_price = p_total_price,
    calendar_sync_status = 'pending', updated_at = now()
  where id = p_id;
end;
$function$;

revoke all on function public.update_booking_services(uuid, jsonb, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.update_booking_services(uuid, jsonb, integer, integer, integer) to service_role;

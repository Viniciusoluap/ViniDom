-- M8/M11: funcionário não exclui agendamentos nem clientes e não altera o preço de uma reserva.
-- O admin e o servidor (chave de serviço) continuam podendo.
create or replace function public.is_admin()
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin';
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

drop policy if exists team_manage_bookings on public.bookings;
drop policy if exists team_read_bookings on public.bookings;
drop policy if exists team_insert_bookings on public.bookings;
drop policy if exists team_update_bookings on public.bookings;
drop policy if exists admin_delete_bookings on public.bookings;
create policy team_read_bookings on public.bookings for select to authenticated using ((select public.is_team_member()));
create policy team_insert_bookings on public.bookings for insert to authenticated with check ((select public.is_team_member()));
create policy team_update_bookings on public.bookings for update to authenticated
  using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy admin_delete_bookings on public.bookings for delete to authenticated using ((select public.is_admin()));

drop policy if exists team_delete_clients on public.clients;
drop policy if exists admin_delete_clients on public.clients;
create policy admin_delete_clients on public.clients for delete to authenticated using ((select public.is_admin()));

create or replace function public.bookings_guard_price()
returns trigger language plpgsql security invoker set search_path = 'public', 'pg_temp' as $$
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'staff'
     and new.total_price is distinct from old.total_price then
    raise exception 'Só o administrador altera valores.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_guard_price on public.bookings;
create trigger bookings_guard_price before update of total_price on public.bookings
  for each row execute function public.bookings_guard_price();

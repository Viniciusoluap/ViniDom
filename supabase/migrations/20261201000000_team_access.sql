-- Acesso da equipe: o funcionário ativo usa o painel completo (agenda de todos, clientes, WhatsApp),
-- menos relatórios, contabilidade e valores por cliente, que o painel mostra só ao admin.
create or replace function public.is_team_member()
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
      or (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'staff'
          and coalesce(auth.jwt() -> 'app_metadata' ->> 'active', 'true') <> 'false'
          and coalesce(auth.jwt() -> 'app_metadata' ->> 'professional_name', '') <> '');
$$;
revoke all on function public.is_team_member() from public, anon;
grant execute on function public.is_team_member() to authenticated;

drop policy if exists authenticated_read_bookings on public.bookings;
drop policy if exists staff_update_own_bookings on public.bookings;
drop policy if exists team_manage_bookings on public.bookings;
create policy team_manage_bookings on public.bookings for all to authenticated
  using ((select public.is_team_member())) with check ((select public.is_team_member()));

drop policy if exists admin_delete_clients on public.clients;
drop policy if exists team_delete_clients on public.clients;
create policy team_delete_clients on public.clients for delete to authenticated
  using ((select public.is_team_member()));

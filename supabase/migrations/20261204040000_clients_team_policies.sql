-- A6(b): clientes só para a equipe ativa (funcionário desativado perde a leitura e a edição).
drop policy if exists team_read_clients on public.clients;
drop policy if exists team_insert_clients on public.clients;
drop policy if exists team_update_clients on public.clients;
create policy team_read_clients on public.clients for select to authenticated using ((select public.is_team_member()));
create policy team_insert_clients on public.clients for insert to authenticated with check ((select public.is_team_member()));
create policy team_update_clients on public.clients for update to authenticated
  using ((select public.is_team_member())) with check ((select public.is_team_member()));

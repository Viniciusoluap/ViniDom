-- M5: datas que o horário fixo não conseguiu marcar (horário ocupado), para o painel avisar.
alter table public.booking_series add column if not exists skipped_dates text[] not null default '{}';

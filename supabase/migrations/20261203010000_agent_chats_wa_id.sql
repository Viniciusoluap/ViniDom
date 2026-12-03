-- Número exato do WhatsApp (wa_id) para responder pela API Oficial e motivo de falha de entrega.
alter table public.agent_chats add column if not exists wa_id text;
alter table public.agent_messages add column if not exists delivery_error text;
alter table public.agent_messages add column if not exists wamid text;
create index if not exists agent_messages_wamid_idx on public.agent_messages (wamid) where wamid is not null;

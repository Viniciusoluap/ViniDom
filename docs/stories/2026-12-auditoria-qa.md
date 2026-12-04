# Auditoria QA (dez/2026) — correções pendentes

Status: **Aprovado para correção (aguardando execução)**
Origem: varredura somente leitura feita com o agente @qa (Quinn) em 03/12/2026: 3 auditorias de código (agenda/agendamentos, WhatsApp/Vicky, painel/segurança), testes de tela no site real (iPad e celular) e no painel com cópia dos dados reais, e consultas só de leitura no banco.
Ordem combinada: prioridade alta → média → baixa.

> **Contexto da Vicky (confirmado pelo dono):** a Vicky parou em 18/11 porque o WhatsApp Web foi **desconectado manualmente no celular** pelo dono do aparelho — não por causa da coexistência com a YCloud. A API Oficial depois foi barrada pela Meta (erro 130497, conta restrita para o Brasil), por isso a Vicky voltou ao WhatsApp Web (PR #55). Sugestão de início: A4, A1, A2, A3, A5, A6.

Já resolvido fora desta lista (PRs #49–#55): Vicky sem receber mensagens (coexistência com a API Oficial; Vicky passou a responder pela YCloud), salão de terça a sábado, diagnóstico do WhatsApp Web, resposta no número exato (wa_id), aviso de falha de entrega e botão "Testar entrega". A API Oficial está barrada pela Meta (erro 130497, conta restrita para o Brasil): a Vicky voltou ao WhatsApp Web até a liberação.

---

## 🔴 Prioridade alta

- [ ] **A1. Site e Vicky não oferecem os horários do Cassiano.** A disponibilidade é calculada para o salão todo antes de escolher o profissional (`src/pages/Booking.jsx` etapas Serviço → Data & Hora → Profissional; `api/booking-availability.js` sem filtro de profissional; RPC `create_public_booking_v2` confere conflito no salão todo; `api/_agent.js` `freeSlots` idem). Efeito real: 03/12 e 04/12 sem nenhum horário no site.
  *Correção:* escolher o profissional antes da data (ou "qualquer profissional" pela união dos horários), filtrar disponibilidade e RPC por `professional_name`, mesma regra na Vicky.
- [ ] **A2. Site mostra e aceita horários de hoje que já passaram.** `getAvailableSlots` não tem `notBefore`; RPC só valida 0–1439.
  *Correção:* filtrar pelo horário atual (Fortaleza) no site e recusar no servidor.
- [ ] **A3. "Editar Serviços" na Agenda pode encavalar horários e passar das 19h.** `Agenda.jsx` → `bookingService.updateBooking` grava direto, sem checar conflito. Causa provável da sobreposição real de 04/12 (Anderson 11:10–12:10 × Bruno 12:00).
  *Correção:* editar por endpoint/RPC no servidor com a mesma checagem de `create_team_booking` (ignorando a própria reserva).
- [x] **A4. Contabilidade mostra R$ 0.** Só soma `attended` e há 74 atendimentos passados ainda `confirmed`.
  *Correção:* lista "pendentes de baixa" com marcação em lote (Atendido/Faltou) + aviso na Contabilidade.
- [ ] **A5. Funcionários e despesas ficam só no aparelho (localStorage).** `staffService.js` e `Contabilidade.jsx` (`vcvisagismo_expenses`). Cada aparelho mostra uma coisa; "Desativar colaborador" não tira o acesso.
  *Correção:* tabelas `staff` e `expenses` no Supabase (RLS), desativar revoga o acesso (`app_metadata.active`) por endpoint de admin.
- [ ] **A6. Segurança.** (a) `POST /api/bookings` aceita preço, serviços, duração, data passada e horário livres vindos do navegador; (b) policies de `clients` usam só o papel e não `is_team_member()` (funcionário desativado ainda lê/altera clientes pela API).
  *Correção:* recalcular serviços/preço/duração no servidor e validar expediente/data; recriar policies de `clients` com `is_team_member()`.
- [ ] **A7. Visão Dia: dois clientes no mesmo horário (profissionais diferentes) ficam um em cima do outro.** `Agenda.jsx` blocos `absolute left-2 right-2`.
  *Correção:* colunas por profissional ou faixas lado a lado.

## 🟡 Prioridade média

- [ ] **M1. Receita diferente em cada tela.** Dashboard, Relatórios e Contabilidade contam `no_show`, bloqueios e futuros de jeitos diferentes. *Correção:* função única (`isRevenue`) com rótulos "previsto" × "realizado".
- [ ] **M2. Clientes:** "Última visita" com data futura; visitas contam faltas; 5 clientes duplicados (com e sem telefone: Gabriel Itz, Francisco Penha, Alisson Mota, Marcelo Monteiro, Eduardo Farias). *Correção:* visita = atendido/data ≤ hoje; unificar duplicados.
- [ ] **M3. Painel não atualiza sozinho** com reservas novas do site/Vicky (realtime removido; polling desligado quando o canal diz "SUBSCRIBED"). *Correção:* polling/refetch ao focar sempre ativo.
- [ ] **M4. Dashboard:** almoço aparece em "Agenda de Hoje" com "Confirmar Presença" (link `wa.me/55` vazio) e conta em "Hoje"/"Mais agendado"; "Cancelar" sem confirmação e sem tratamento de erro.
- [ ] **M5. Horário fixo de cliente** pula o dia quando o *outro* profissional está ocupado; datas puladas na renovação automática não são avisadas. (`api/_series.js`)
- [ ] **M6. Agenda desenha com a duração comercial** (Botox 1h30 em vez de 2h operacionais) e esconde reservas fora de 9–19h.
- [ ] **M7. Exclusão/edição por telefone usa sufixo** (`%8462-6896`): pode atingir outro cliente com mesmo final ou deixar reservas sem telefone mascarado. (`bookingService.js`)
- [ ] **M8. Funcionário pode excluir cliente e todo o histórico de atendimentos** (some receita passada). *Correção:* só admin; anonimizar em vez de apagar.
- [ ] **M9. Link .ics da agenda traz o WhatsApp dos clientes** e qualquer funcionário copia. *Correção:* só admin, texto correto, sem telefone (ou opcional).
- [ ] **M10. Vicky: mensagem do cliente só é gravada depois da resposta da IA** (se passar de 60 s, perde). *Correção:* gravar antes de chamar a IA (já é assim no webhook da YCloud; conferir caminho atual).
- [ ] **M11. Funcionário vê o preço de cada reserva** no Dashboard/Agenda e pode alterar `total_price` pela API (regra: não ver valores de clientes).
- [ ] **M12. Erros de sincronização com o Google** podem deixar tela e banco diferentes (`updateBookingStatus` lança erro depois de gravar; `onUpdateStatus` sem catch).
- [ ] **M13. Configurações de integração** (YCloud, link .ics) podem ser trocadas/apagadas por funcionário. *Correção:* `requireAdmin`.

## ⚪ Prioridade baixa

- [ ] **B1.** Pausas < 15 min nunca sincronizam com o Google (`_calendar.js` mínimo 15).
- [ ] **B2.** Encerrar série só apaga os eventos do Google no cron do dia seguinte; DELETE 404/410 vira falha eterna.
- [ ] **B3.** Pós-atendimento e retorno são enviados para quem faltou (`_followups.js`).
- [ ] **B4.** Contabilidade: "1.234,56" vira R$ 1,23 (parse de milhar).
- [ ] **B5.** Selos enganosos: "Conectado ao banco" e "Backend configurado" verdes mesmo com falhas.
- [ ] **B6.** DAS do MEI só nos meses com receita e valores fixos de 2025.
- [ ] **B7.** `client-lookup` devolve o nome completo de qualquer telefone sem limite de tentativas.
- [ ] **B8.** Datas agrupadas por `new Date(b.date)` em vez de `dateKey` (formatos diferentes de `date` entre site, painel e Vicky).
- [ ] **B9.** 13 avisos de lint (`set-state-in-effect`, `exhaustive-deps`); cabeçalho do painel sem quebra em 360 px.

---

## Evidências de tela (03/12/2026)
- Site (iPad): 03/12 e 04/12 sem horários; 05/12 só 17:20; 07/12 dia inteiro (antes da mudança para terça–sábado). Sem erros de console.
- Painel com dados reais: Dashboard 56 agendamentos em dezembro × Relatórios 51; Contabilidade R$ 0; Clientes 87 (com duplicados).
- Banco: 74 passados `confirmed`; 5 sobreposições do mesmo profissional (4 em agosto, 1 em 04/12).

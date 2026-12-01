# Correções de dezembro/2026 (plano AIOX)

Fluxo: @po organiza as histórias e o critério de pronto · @dev implementa · @qa testa · @devops publica (migração + produção a cada fase, autorizado pelo dono).

## Fase 0 — Vicky
- **0.1** Vicky parada desde 18/11 09:07: número conectado na YCloud desligou o WhatsApp Web. Pronto quando: WhatsApp Web reconectado (ação do dono) e mensagens voltando a entrar.

## Fase 1 — Acessos (correção 11)
- **11** Funcionário usa o painel completo; não vê Relatórios, Contabilidade nem valores por cliente (total gasto, receita no dashboard e por profissional). Preço de serviço continua visível.
  Pronto quando: banco libera agenda de todos ao funcionário ativo; APIs aceitam admin e funcionário; abas e valores somem para o funcionário.

## Fase 2 — Agenda
- **9** Intervalo de 10 min entre atendimentos, grade de 10 em 10 min (site, Vicky, painel).
- **7** Almoço e pausas: dia, saída/volta, recorrência (só o dia, diária nos dias abertos, semanal, quinzenal, mensal), até quando (padrão 3 meses), profissional.
- **8** Horário fixo de cliente fiel: recorrência, dia, horário, serviço, profissional, data final opcional; sem data final mantém 60 dias lançados; pula horário ocupado e avisa.

## Fase 3 — WhatsApp
- **1** Remover "API Oficial direto na Meta".
- **2** Modelos só na aba Templates, com status da Meta; disparo em massa só pela YCloud e só com modelos aprovados; Vicky fica no WhatsApp Web; sai a opção "Por onde a Vicky atende".
- **5** "Contatar" (Follow-up e Aniversariantes) abre a conversa no painel.
- **6** "Selecionar todos" no topo dos destinatários.

## Fase 4 — Relatórios
- **3** "Imprimir relatório" gera PDF (funciona no iPad).
- **4** Relatório conta clientes sem telefone.

## Fase 5 — AVEC
- **10** Aba AVEC usando o Google Agenda como ponte; conferir os 36 pendentes de sincronização.

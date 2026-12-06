# Regras do repositório para agentes

## Orquestração obrigatória pelo AIOX (REGRA FIXA — estabelecida pelo dono em 06/12/2026)

Palavras do dono: "Deixe na memória sempre a obrigação de utilizar a orquestração de qualquer execução pelo aiox; isso
tem que ser uma regra fixa em todos os repositórios". Vale para este e para todos os repositórios do dono, e para
qualquer agente (Claude, Codex ou outro).

1. **Toda execução passa pela orquestração do AIOX** — implementação, correção, revisão, pesquisa, banco de dados,
   publicação. Nada é feito "por fora" do fluxo dos agentes.
2. **Cada tarefa vai ao agente dono dela**: história/epic → `@pm` / `@sm` / `@po`; código → `@dev`; arquitetura →
   `@architect`; banco e migrações → `@data-engineer`; testes e portão de qualidade → `@qa`; interface → `@ux-design-expert`;
   pesquisa → `@analyst`; push, PR, merge e publicação → `@devops`. Em sessão do Claude Code, isso é feito com os
   subagentes `aiox-*` (ex.: `aiox-dev`, `aiox-qa`, `aiox-devops`) ou com as skills do AIOX (`full-sdc`, `wave-execute`,
   `develop-story`, `review-story`...). Frentes independentes rodam em paralelo, cada uma com o seu agente.
3. **Fluxo padrão**: Story Development Cycle (`@sm` cria → `@po` valida → `@dev` implementa → `@qa` aprova → `@devops`
   publica). Nada é dado como concluído sem o portão de QA.
4. **Repositório sem o AIOX instalado** (sem `.aiox-core/`): a regra continua valendo — usar os subagentes `aiox-*`
   disponíveis na sessão, seguindo o mesmo fluxo e a mesma divisão de papéis.
5. Exceção só para consulta rápida que não altera nada (ler um arquivo, responder uma dúvida). Qualquer mudança em
   código, dados, documentos ou configuração passa pela orquestração.
6. Esta regra soma-se às demais regras do repositório (autorizações, confirmações exigidas pelo dono, handoff a cada
   etapa); não as substitui.

## Mapa do código — graphify (REGRA FIXA — estabelecida pelo dono em 06/12/2026)

1. **Antes de procurar ou ler arquivos, consultar o mapa**: `graphify query "<pergunta>"` para perguntas amplas sobre
   como uma funcionalidade se espalha pelo código; `graphify path "<A>" "<B>"` para a relação entre dois pontos;
   `graphify explain "<conceito>"` para um conceito específico. Para buscas estruturais precisas, usar
   `graphify def NOME`, `graphify callers NOME`, `graphify importers ARQUIVO` ou `graphify outline ARQUIVO`. Abrir
   arquivos brutos só nas linhas que esses comandos apontarem. Repassar esta regra a todo subagente que explorar código.
2. **Onde fica o mapa**: em `graphify-out/` (fora do git, listado no `.gitignore`). É atualizado automaticamente pelo
   hook de início de sessão (`.claude/hooks/graphify-setup.sh`) ou manualmente com `graphify update .`. As pastas de
   agentes ficam fora do mapa pelo `.graphifyignore`.
3. **Se o graphify não estiver instalado**: instalar (skill "instalar-graphify", ou `uv tool install "graphifyy[sql]"`)
   e montar o mapa com `graphify update .`.
4. Esta regra vale junto com a orquestração obrigatória pelo AIOX; não a substitui.

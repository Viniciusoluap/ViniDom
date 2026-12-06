# Mapa do código com graphify (plano AIOX)

Fluxo: @sm cria · @po valida · @dev implementa · @qa aprova · @devops publica (commit, PR e merge autorizados pelo dono em 06/12/2026).

Contexto: o dono pediu o graphify em todos os repositórios para que o agente consulte um mapa do código antes de abrir
arquivos. Medição: 144 arquivos de código do sistema; sem as pastas de agentes o mapa tem 1.028 nós, 2.930 ligações e
59 comunidades. O ganho é pequeno, e o dono confirmou a instalação assim mesmo.

## Critério de pronto
- [x] `.claude/hooks/graphify-setup.sh` (executável): SessionStart; instala `graphifyy[sql]` se faltar
      (uv → pipx → pip), exporta o PATH em `$CLAUDE_ENV_FILE`, roda `graphify update .` em segundo plano, sempre `exit 0`.
- [x] `.claude/settings.json` mantém as chaves existentes e ganha os hooks SessionStart (`startup`, `compact`) e
      PreToolUse (`Bash|Grep` → `hook-guard search`, `Read|Glob` → `hook-guard read`), sem caminho absoluto.
- [x] Seção "Mapa do código — graphify" no CLAUDE.md, em português.
- [x] `graphify-out/` no `.gitignore`; `.graphifyignore` com as pastas de agentes.
- [x] QA: JSON válido, hook de busca devolve o aviso numa máquina limpa, `graphify query` aponta os arquivos certos.

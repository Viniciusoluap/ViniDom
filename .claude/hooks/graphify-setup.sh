#!/usr/bin/env bash
# SessionStart (startup): garante o graphify e atualiza o mapa do código em segundo plano.
# Nunca falha: qualquer erro é ignorado e o script sempre termina com exit 0.

export PATH="$HOME/.local/bin:$PATH"

if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$CLAUDE_ENV_FILE" 2>/dev/null || true
fi

if ! command -v graphify >/dev/null 2>&1; then
  if command -v uv >/dev/null 2>&1; then
    uv tool install "graphifyy[sql]" >/dev/null 2>&1 || true
  fi
  if ! command -v graphify >/dev/null 2>&1 && command -v pipx >/dev/null 2>&1; then
    pipx install "graphifyy[sql]" >/dev/null 2>&1 || true
  fi
  if ! command -v graphify >/dev/null 2>&1; then
    python3 -m pip install --user --break-system-packages "graphifyy[sql]" >/dev/null 2>&1 \
      || pip install --user --break-system-packages "graphifyy[sql]" >/dev/null 2>&1 || true
  fi
  hash -r 2>/dev/null || true
fi

if command -v graphify >/dev/null 2>&1; then
  cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null && \
    nohup graphify update . </dev/null >/dev/null 2>&1 &
fi

exit 0

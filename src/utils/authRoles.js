// Perfil de quem está logado: 'admin', 'staff' (funcionário ativo) ou null (sem acesso).
export function roleOf(session) {
  const metadata = session?.user?.app_metadata || {};
  if (metadata.role === 'admin') return 'admin';
  if (metadata.role === 'staff' && metadata.active !== false && metadata.professional_name) return 'staff';
  return null;
}

// Admin e funcionários usam o mesmo painel; o que cada um vê é decidido lá dentro.
export function homeForSession(session) {
  return roleOf(session) ? '/admin' : null;
}

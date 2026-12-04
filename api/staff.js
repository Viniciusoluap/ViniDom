import { getAdminClient, parseBody, requireAdmin, requireTeam, sendJson } from '../src/server/supabaseServer.js';

const COLOR = /^#[0-9a-f]{6}$/i;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const initialsOf = (name) => String(name || '').trim().split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase();

export function cleanMember(input = {}) {
  const name = String(input.name || '').trim().slice(0, 80);
  const row = {
    name,
    role: String(input.role || 'Profissional').trim().slice(0, 80) || 'Profissional',
    color: COLOR.test(String(input.color || '')) ? input.color : '#1a1a2e',
    initials: String(input.initials || '').trim().slice(0, 3).toUpperCase() || initialsOf(name),
    email: EMAIL.test(String(input.email || '').trim()) ? String(input.email).trim().toLowerCase() : null,
  };
  if (input.active !== undefined) row.active = input.active !== false;
  return row;
}

const toClient = (row, { withEmail }) => ({
  id: row.id, name: row.name, role: row.role, color: row.color, initials: row.initials, active: row.active,
  ...(withEmail ? { email: row.email || '' } : {}),
});

// Liga/desliga o acesso ao painel do funcionário com esse e-mail (nunca mexe em conta de admin).
async function syncAccess(supabase, { email, active, name }) {
  if (!email) return 'sem e-mail';
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) return 'falha ao consultar acessos';
  const user = (data?.users || []).find((u) => String(u.email || '').toLowerCase() === email);
  if (!user) return 'sem conta de acesso';
  const meta = user.app_metadata || {};
  if (meta.role === 'admin') return 'admin';
  const next = { ...meta, active, ...(name ? { professional_name: name } : {}) };
  if (!meta.role) next.role = 'staff';
  const { error: updateError } = await supabase.auth.admin.updateUserById(user.id, { app_metadata: next });
  return updateError ? 'falha ao atualizar acesso' : (active ? 'acesso liberado' : 'acesso bloqueado');
}

// GET público: profissionais ativos (site). GET da equipe: todos, com e-mail. POST (admin): add | update | delete | import.
export default async function handler(req, res) {
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor não configurado.' });

  if (req.method === 'GET') {
    const team = req.headers.authorization ? !(await requireTeam(req)).error : false;
    let query = supabase.from('staff_members').select('*').order('id');
    if (!team) query = query.eq('active', true);
    const { data, error } = await query;
    if (error) return sendJson(res, 500, { error: 'Não foi possível carregar a equipe.' });
    return sendJson(res, 200, { staff: (data || []).map((row) => toClient(row, { withEmail: team })) });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }

  const auth = await requireAdmin(req);
  if (auth.error) return sendJson(res, auth.status, { error: 'Só o administrador altera a equipe.' });
  const body = parseBody(req) || {};
  const now = new Date().toISOString();

  if (body.action === 'add') {
    const row = cleanMember(body.member);
    if (row.name.length < 2) return sendJson(res, 400, { error: 'Informe o nome.' });
    const { data, error } = await supabase.from('staff_members').insert({ ...row, active: true }).select('*').single();
    if (error) return sendJson(res, 400, { error: error.code === '23505' ? 'Já existe alguém com esse nome.' : 'Não foi possível salvar.' });
    const access = await syncAccess(supabase, { email: data.email, active: true, name: data.name });
    return sendJson(res, 200, { member: toClient(data, { withEmail: true }), access });
  }

  if (body.action === 'update') {
    const { data: current } = await supabase.from('staff_members').select('*').eq('id', body.id).maybeSingle();
    if (!current) return sendJson(res, 404, { error: 'Colaborador não encontrado.' });
    const patch = cleanMember({ ...current, ...body.member });
    const { data, error } = await supabase.from('staff_members').update({ ...patch, updated_at: now }).eq('id', current.id).select('*').single();
    if (error) return sendJson(res, 400, { error: error.code === '23505' ? 'Já existe alguém com esse nome.' : 'Não foi possível salvar.' });
    let access = null;
    if (data.active !== current.active || data.email !== current.email || data.name !== current.name) {
      if (current.email && current.email !== data.email) await syncAccess(supabase, { email: current.email, active: false });
      access = await syncAccess(supabase, { email: data.email, active: data.active, name: data.name });
    }
    return sendJson(res, 200, { member: toClient(data, { withEmail: true }), access });
  }

  if (body.action === 'delete') {
    const { data: current } = await supabase.from('staff_members').select('*').eq('id', body.id).maybeSingle();
    if (!current) return sendJson(res, 404, { error: 'Colaborador não encontrado.' });
    const { count } = await supabase.from('staff_members').select('id', { count: 'exact', head: true });
    if ((count || 0) <= 1) return sendJson(res, 400, { error: 'A equipe precisa ter pelo menos uma pessoa.' });
    await supabase.from('staff_members').delete().eq('id', current.id);
    const access = await syncAccess(supabase, { email: current.email, active: false });
    return sendJson(res, 200, { ok: true, access });
  }

  // Primeira vez: traz o que estava salvo no aparelho (sem sobrescrever o que já está no banco).
  if (body.action === 'import') {
    const members = (Array.isArray(body.members) ? body.members : []).slice(0, 50).map(cleanMember).filter((m) => m.name.length >= 2);
    const { data: existing } = await supabase.from('staff_members').select('*');
    let added = 0;
    for (const member of members) {
      const found = (existing || []).find((row) => row.name.toLowerCase() === member.name.toLowerCase());
      if (!found) {
        const { error } = await supabase.from('staff_members').insert({ ...member, active: member.active !== false });
        if (!error) added += 1;
      } else if (!found.email && member.email) {
        await supabase.from('staff_members').update({ email: member.email, updated_at: now }).eq('id', found.id);
      }
    }
    return sendJson(res, 200, { added });
  }

  return sendJson(res, 400, { error: 'Ação inválida.' });
}

import { getAdminClient, parseBody, requireAdmin, sendJson } from '../src/server/supabaseServer.js';
import { localNow } from '../src/server/agentUtils.js';

const comparable = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.startsWith('55') && (digits.length === 12 || digits.length === 13) ? digits.slice(2) : digits;
};

// M8: excluir cliente é só do admin. Agendamentos futuros são cancelados e o histórico fica,
// sem os dados pessoais, para a receita passada não sumir. M7: compara o número completo (com DDD).
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  const auth = await requireAdmin(req);
  if (auth.error) return sendJson(res, auth.status, { error: 'Só o administrador exclui clientes.' });
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor não configurado.' });

  const body = parseBody(req) || {};
  if (body.action !== 'delete') return sendJson(res, 400, { error: 'Ação inválida.' });
  const target = comparable(body.phone);
  if (target.length < 10) return sendJson(res, 400, { error: 'WhatsApp inválido.' });

  const { data: candidates, error } = await supabase.from('bookings')
    .select('id, client_phone, date_key, status').ilike('client_phone', `%${target.slice(-8)}%`).limit(2000);
  if (error) return sendJson(res, 500, { error: 'Não foi possível localizar os agendamentos.' });
  const mine = (candidates || []).filter((row) => comparable(row.client_phone) === target);
  const today = localNow().dateKey;
  const future = mine.filter((row) => row.date_key >= today && row.status === 'confirmed').map((row) => row.id);
  const now = new Date().toISOString();

  if (future.length) {
    await supabase.from('bookings').update({ status: 'cancelled', updated_at: now }).in('id', future);
  }
  if (mine.length) {
    await supabase.from('bookings').update({
      client_name: 'Cliente excluído', client_phone: '', client_email: null, client_notes: null, client_birthdate: null, updated_at: now,
    }).in('id', mine.map((row) => row.id));
  }
  await supabase.from('clients').delete().eq('phone_digits', target);
  return sendJson(res, 200, { ok: true, cancelled: future.length, anonymized: mine.length });
}

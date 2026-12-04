import { getAdminClient, parseBody, requireAdmin, sendJson } from '../src/server/supabaseServer.js';

// Despesas da Contabilidade (só admin). Valor em reais com centavos.
export function cleanExpense(input = {}) {
  const description = String(input.description ?? input.desc ?? '').trim().slice(0, 200);
  const value = Math.round(Number(input.value) * 100) / 100;
  const month = Number(input.month);
  const year = Number(input.year);
  if (!description || !(value > 0) || !Number.isInteger(month) || month < 0 || month > 11 || !Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return { description, value, month, year };
}

const toClient = (row) => ({ id: row.id, desc: row.description, value: Number(row.value), month: row.month, year: row.year });

export default async function handler(req, res) {
  const auth = await requireAdmin(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor não configurado.' });

  if (req.method === 'GET') {
    const { data, error } = await supabase.from('expenses').select('*').order('year').order('month').order('created_at');
    if (error) return sendJson(res, 500, { error: 'Não foi possível carregar as despesas.' });
    const { data: mei } = await supabase.from('integration_settings').select('value').eq('key', 'mei').maybeSingle();
    return sendJson(res, 200, { expenses: (data || []).map(toClient), das: Number(mei?.value?.das) || null });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  const body = parseBody(req) || {};
  if (body.action === 'add') {
    const row = cleanExpense(body.expense);
    if (!row) return sendJson(res, 400, { error: 'Confira descrição, valor e mês.' });
    const { data, error } = await supabase.from('expenses').insert(row).select('*').single();
    if (error) return sendJson(res, 400, { error: 'Não foi possível salvar.' });
    return sendJson(res, 200, { expense: toClient(data) });
  }
  if (body.action === 'das') {
    const das = Math.round(Number(body.value) * 100) / 100;
    if (!(das > 0 && das < 1000)) return sendJson(res, 400, { error: 'Valor do DAS inválido.' });
    await supabase.from('integration_settings').upsert({ key: 'mei', value: { das }, updated_at: new Date().toISOString() });
    return sendJson(res, 200, { das });
  }
  if (body.action === 'delete') {
    const { error } = await supabase.from('expenses').delete().eq('id', String(body.id || ''));
    if (error) return sendJson(res, 400, { error: 'Não foi possível excluir.' });
    return sendJson(res, 200, { ok: true });
  }
  if (body.action === 'import') {
    const rows = (Array.isArray(body.expenses) ? body.expenses : []).slice(0, 500).map(cleanExpense).filter(Boolean);
    if (!rows.length) return sendJson(res, 200, { added: 0 });
    const { data: existing } = await supabase.from('expenses').select('description, value, month, year');
    const key = (r) => `${r.description}|${Number(r.value).toFixed(2)}|${r.month}|${r.year}`;
    const seen = new Set((existing || []).map(key));
    const fresh = rows.filter((r) => !seen.has(key(r)));
    if (fresh.length) {
      const { error } = await supabase.from('expenses').insert(fresh);
      if (error) return sendJson(res, 400, { error: 'Não foi possível importar.' });
    }
    return sendJson(res, 200, { added: fresh.length });
  }
  return sendJson(res, 400, { error: 'Ação inválida.' });
}

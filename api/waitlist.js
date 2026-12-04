import { getAdminClient, parseBody, requireTeam, sendJson } from '../src/server/supabaseServer.js';
import { SERVICES } from '../src/utils/constants.js';
import { addDaysToKey, localNow, normalizePhoneDigits } from '../src/server/agentUtils.js';
import { secretMatches } from './_whatsapp.js';
import { joinWaitlist, leaveWaitlist, processWaitlist, processWaitlistSafely } from './_waitlist.js';

const isCron = (req) => {
  const header = req.headers.authorization || '';
  return Boolean(process.env.CRON_SECRET) && secretMatches(header.startsWith('Bearer ') ? header.slice(7) : '', process.env.CRON_SECRET);
};

// Lista de espera.
// GET com o segredo do cron (a cada 5 min): oferece vagas e vence ofertas sem resposta.
// GET da equipe: lista. POST da equipe: { action: 'process' | 'remove' | 'add' }.
export default async function handler(req, res) {
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor não configurado.' });

  if (req.method === 'GET' && isCron(req)) {
    const summary = await processWaitlist(supabase).catch((error) => ({ error: error.message }));
    return sendJson(res, summary.error ? 500 : 200, summary);
  }

  const auth = await requireTeam(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });

  if (req.method === 'GET') {
    const today = localNow().dateKey;
    const [entries, offers, openings] = await Promise.all([
      supabase.from('waitlist_entries').select('*').gte('date_key', addDaysToKey(today, -7))
        .order('date_key', { ascending: true }).order('created_at', { ascending: true }).limit(300),
      supabase.from('waitlist_offers').select('id, entry_id, date_key, time_slot, professional_name, status, sent_at, expires_at')
        .gte('date_key', addDaysToKey(today, -7)).order('sent_at', { ascending: false }).limit(300),
      supabase.from('waitlist_openings').select('id, date_key, time_slot, professional_name, client_name, reason, status, created_at')
        .gte('date_key', addDaysToKey(today, -7)).order('created_at', { ascending: false }).limit(100),
    ]);
    if (entries.error || offers.error || openings.error) return sendJson(res, 500, { error: 'Não foi possível carregar a lista de espera.' });
    return sendJson(res, 200, { today, entries: entries.data || [], offers: offers.data || [], openings: openings.data || [] });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }

  const body = parseBody(req) || {};
  if (body.action === 'process') {
    return sendJson(res, 200, (await processWaitlistSafely(supabase)) || {});
  }
  if (body.action === 'remove') {
    const ok = await leaveWaitlist(supabase, { entryId: body.id });
    if (ok) await processWaitlistSafely(supabase);
    return sendJson(res, ok ? 200 : 404, ok ? { ok } : { error: 'Cliente não encontrado na lista.' });
  }
  if (body.action === 'add') {
    const phoneDigits = normalizePhoneDigits(body.phone);
    const services = (Array.isArray(body.serviceIds) ? body.serviceIds : [])
      .map((id) => SERVICES.find((s) => s.id === Number(id))).filter(Boolean);
    if (!phoneDigits) return sendJson(res, 400, { error: 'Informe o WhatsApp com DDD.' });
    if (String(body.name || '').trim().length < 2) return sendJson(res, 400, { error: 'Informe o nome do cliente.' });
    if (!services.length) return sendJson(res, 400, { error: 'Escolha ao menos um serviço.' });
    const result = await joinWaitlist(supabase, {
      phoneDigits, name: body.name, dateKey: String(body.dateKey || ''), services,
      professional: String(body.professional || '').trim() || null, notes: body.notes,
    });
    if (result.error) return sendJson(res, 400, { error: result.error });
    return sendJson(res, 200, result);
  }
  return sendJson(res, 400, { error: 'Ação inválida.' });
}

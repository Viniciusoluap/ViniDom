import crypto from 'node:crypto';
import { getCalendarConfig, isCalendarConfigured } from './_calendar.js';
import { reconcileCalendar } from './_reconcile.js';
import { readSetting } from './_whatsapp.js';
import { localNow } from '../src/server/agentUtils.js';
import { getAdminClient, parseBody, requireTeam, sendJson } from '../src/server/supabaseServer.js';

const SITE_URL = 'https://vcvisagismo.com';
const feedUrlFor = (token) => (token ? `${SITE_URL}/api/calendar-feed?k=${token}` : '');

async function statusPayload(supabase, config, { admin = true } = {}) {
  const today = localNow().dateKey;
  const result = await supabase.from('bookings')
    .select('calendar_sync_status, date_key, calendar_sync_error')
    .neq('status', 'cancelled')
    .limit(5000);
  const counts = {};
  const upcoming = {};
  let lastError = null;
  for (const row of result.data || []) {
    const status = row.calendar_sync_status || 'pending';
    counts[status] = (counts[status] || 0) + 1;
    if (row.date_key >= today) {
      upcoming[status] = (upcoming[status] || 0) + 1;
      if (status === 'failed' && row.calendar_sync_error) lastError = row.calendar_sync_error;
    }
  }
  const feed = (await readSetting(supabase, 'calendar_feed')) || {};
  return {
    configured: isCalendarConfigured(config),
    required: config.required,
    calendarIdConfigured: Boolean(config.calendarId),
    counts,
    upcoming,
    lastError,
    feedUrl: admin ? feedUrlFor(feed.token) : '',
  };
}

// Status do Google Agenda, "Sincronizar agora" e o link da agenda (.ics) para outros apps, como o Avec.
export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  const auth = await requireTeam(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });
  const config = getCalendarConfig();
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { configured: false, error: 'Servidor de reservas não configurado.' });

  if (req.method === 'POST') {
    const body = parseBody(req) || {};
    if (body.action === 'sync') {
      if (!isCalendarConfigured(config)) return sendJson(res, 503, { error: 'Google Agenda não configurado no servidor.' });
      try {
        const summary = await reconcileCalendar(supabase, config, { limit: 40 });
        return sendJson(res, 200, { summary, ...(await statusPayload(supabase, config, { admin: auth.role === 'admin' })) });
      } catch (error) {
        return sendJson(res, 502, { error: error.message || 'Falha ao sincronizar.' });
      }
    }
    if (body.action === 'feed') {
      if (auth.role !== 'admin') return sendJson(res, 403, { error: 'Só o administrador gera o link da agenda.' });
      // Gera (ou troca) o link secreto da agenda. Trocar invalida o link antigo.
      const token = crypto.randomBytes(24).toString('hex');
      await supabase.from('integration_settings').upsert({ key: 'calendar_feed', value: { token }, updated_at: new Date().toISOString() });
      return sendJson(res, 200, await statusPayload(supabase, config, { admin: auth.role === 'admin' }));
    }
    return sendJson(res, 400, { error: 'Ação inválida.' });
  }
  return sendJson(res, 200, await statusPayload(supabase, config, { admin: auth.role === 'admin' }));
}

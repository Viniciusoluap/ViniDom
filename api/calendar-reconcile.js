import { getCalendarConfig, isCalendarConfigured } from './_calendar.js';
import { reconcileCalendar } from './_reconcile.js';
import { extendAllSeries } from './_series.js';
import { getAdminClient, sendJson } from '../src/server/supabaseServer.js';

function authorized(req) {
  const secret = process.env.CRON_SECRET || '';
  const header = req.headers.authorization || '';
  return Boolean(secret && header === `Bearer ${secret}`);
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  if (!authorized(req)) {
    console.warn('[calendar-reconcile] Chamada sem autorização (confira o CRON_SECRET).');
    return sendJson(res, 401, { error: 'Não autorizado.' });
  }

  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor de reservas não configurado.' });
  // Renova almoços/pausas e horários fixos antes de sincronizar com o Google.
  let series = null;
  try {
    series = await extendAllSeries(supabase);
  } catch (error) {
    console.error('[series] Falha ao renovar séries:', error.message);
  }
  const config = getCalendarConfig();
  if (!isCalendarConfigured(config)) return sendJson(res, 503, { error: 'Google Calendar não configurado.', series });

  const summary = await reconcileCalendar(supabase, config);
  console.log('[calendar-reconcile]', JSON.stringify({ series, summary }));
  return sendJson(res, 200, { configured: true, summary, series });
}

import { getAdminClient, parseBody, requireTeam, sendJson } from '../src/server/supabaseServer.js';
import { SERVICES } from '../src/utils/constants.js';
import { getDurationTotals, getOperationalDuration } from '../src/utils/bookingDuration.js';
import { localNow } from '../src/server/agentUtils.js';
import { materializeSeries, validateSeriesInput } from './_series.js';
import { getCalendarConfig, isCalendarConfigured } from './_calendar.js';
import { reconcileCalendar } from './_reconcile.js';

const BLOCK_SERVICE = { id: 0, name: 'Bloqueio de horário', price: 0, category: 'Bloqueio' };

// Almoço/pausas e horário fixo de clientes fiéis: cria, lista e encerra séries de agendamentos.
export default async function handler(req, res) {
  const auth = await requireTeam(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor de reservas não configurado.' });
  const today = localNow().dateKey;

  if (req.method === 'GET') {
    let query = supabase.from('booking_series').select('*').eq('active', true).order('created_at', { ascending: false }).limit(200);
    if (req.query?.kind) query = query.eq('kind', String(req.query.kind));
    const { data, error } = await query;
    if (error) return sendJson(res, 500, { error: 'Não foi possível carregar as séries.' });
    const ids = (data || []).map((row) => row.id);
    let upcoming = [];
    if (ids.length) {
      const result = await supabase.from('bookings').select('series_id, date_key')
        .in('series_id', ids).gte('date_key', today).neq('status', 'cancelled').order('date_key');
      upcoming = result.data || [];
    }
    const series = (data || []).map((row) => {
      const dates = upcoming.filter((b) => b.series_id === row.id).map((b) => b.date_key);
      return { ...row, nextDate: dates[0] || null, upcomingCount: dates.length };
    });
    return sendJson(res, 200, { series });
  }

  if (req.method === 'POST') {
    const input = parseBody(req);
    if (!input || typeof input !== 'object') return sendJson(res, 400, { error: 'Dados inválidos.' });
    let services;
    let duration = Number(input.duration);
    if (input.kind === 'client') {
      const ids = Array.isArray(input.serviceIds) ? input.serviceIds : [];
      services = ids.map((id) => SERVICES.find((service) => service.id === id)).filter(Boolean);
      if (services.length !== ids.length || ids.length > 10) return sendJson(res, 400, { error: 'Serviço inválido.' });
      duration = getDurationTotals(services).operationalDuration;
      services = services.map(({ id, name, duration: d, price, category }) =>
        ({ id, name, duration: d, operationalDuration: getOperationalDuration({ duration: d }), price, category }));
    } else {
      services = [{ ...BLOCK_SERVICE, duration }];
    }
    const problem = validateSeriesInput({ ...input, duration }, { services });
    if (problem) return sendJson(res, 400, { error: problem });
    if (input.startDate < today) return sendJson(res, 400, { error: 'A data de início não pode ser anterior a hoje.' });

    const row = {
      kind: input.kind,
      label: input.kind === 'pause' ? String(input.label || 'Almoço').trim().slice(0, 60) || 'Almoço' : null,
      professional_name: input.professional.trim(),
      client_name: input.kind === 'client' ? String(input.clientName).trim().slice(0, 120) : null,
      client_phone: input.kind === 'client' ? String(input.clientPhone || '').trim().slice(0, 30) : null,
      services,
      time_slot: Number(input.timeSlot),
      duration,
      recurrence: input.recurrence,
      start_date: input.startDate,
      end_date: input.recurrence === 'once' ? input.startDate : (input.endDate || null),
      created_by: auth.user.id,
    };
    const { data: series, error } = await supabase.from('booking_series').insert(row).select('*').single();
    if (error) return sendJson(res, 500, { error: 'Não foi possível salvar.' });
    try {
      const result = await materializeSeries(supabase, series);
      return sendJson(res, 200, { series, ...result });
    } catch (err) {
      await supabase.from('booking_series').delete().eq('id', series.id);
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (req.method === 'DELETE') {
    const input = parseBody(req) || {};
    const id = String(input.id || req.query?.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return sendJson(res, 400, { error: 'Série inválida.' });
    const now = new Date().toISOString();
    const { error } = await supabase.from('booking_series').update({ active: false, ended_at: now }).eq('id', id);
    if (error) return sendJson(res, 500, { error: 'Não foi possível encerrar.' });
    const { data: cancelled } = await supabase.from('bookings')
      .update({ status: 'cancelled', updated_at: now })
      .eq('series_id', id).gte('date_key', today).neq('status', 'cancelled')
      .select('id');
    // B2: tira os eventos do Google na hora, em vez de esperar o cron do dia seguinte.
    const config = getCalendarConfig();
    if ((cancelled || []).length && isCalendarConfigured(config)) {
      await reconcileCalendar(supabase, config, { limit: 40 }).catch((err) => console.error('[series] Google:', err.message));
    }
    return sendJson(res, 200, { ended: true, cancelled: (cancelled || []).length });
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return sendJson(res, 405, { error: 'Método não permitido.' });
}

import { createBooking } from './bookings.js';
import { getCalendarBusySlots, getCalendarConfig, isCalendarConfigured } from './_calendar.js';
import { getAdminClient, parseBody, requireTeam, sendJson } from '../src/server/supabaseServer.js';
import { isOpenDay, localNow } from '../src/server/agentUtils.js';
import { SERVICES } from '../src/utils/constants.js';
import { getDurationTotals } from '../src/utils/bookingDuration.js';
import { getTeamSlots } from '../src/utils/availability.js';

const isDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

function pickServices(ids) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10 || new Set(ids).size !== ids.length) return null;
  const services = ids.map((id) => SERVICES.find((service) => service.id === Number(id)));
  return services.some((service) => !service) ? null : services;
}

// Agenda do dia vista pela equipe: agendamentos (com profissional) + eventos externos do Google.
async function teamDay(supabase, dateKey) {
  const { data, error } = await supabase.from('bookings')
    .select('time_slot, total_duration, operational_duration, professional_name')
    .eq('date_key', dateKey).not('status', 'in', '(cancelled,no_show)').limit(300);
  if (error) throw new Error('Não foi possível consultar a agenda.');
  const dayBookings = (data || []).map((row) => ({
    timeSlot: row.time_slot,
    totalDuration: row.operational_duration || (row.total_duration === 90 ? 120 : row.total_duration),
    professional: row.professional_name || null,
  }));
  let externalBusy = [];
  const config = getCalendarConfig();
  if (isCalendarConfigured(config)) {
    externalBusy = await getCalendarBusySlots(dateKey, config).catch(() => []);
  }
  return { dayBookings, externalBusy };
}

function slotsFor({ dateKey, professional, services, day }) {
  const { operationalDuration } = getDurationTotals(services);
  const now = localNow();
  return getTeamSlots({
    duration: operationalDuration,
    professional,
    ...day,
    notBefore: dateKey === now.dateKey ? now.minutes : -1,
  });
}

// PATCH: troca os serviços de uma reserva, conferindo conflito no servidor (A3).
async function editServices(supabase, input, res) {
  const services = pickServices(input?.serviceIds);
  if (!services) return sendJson(res, 400, { error: 'Selecione pelo menos um serviço válido.' });
  if (!/^[0-9a-f-]{36}$/i.test(String(input?.id || ''))) return sendJson(res, 400, { error: 'Agendamento inválido.' });
  const { commercialDuration, operationalDuration } = getDurationTotals(services);
  const payload = {
    services: services.map(({ id, name, duration, operationalDuration: durationOperational, price }) =>
      ({ id, name, duration, operationalDuration: durationOperational, price })),
    totalDuration: commercialDuration,
    operationalDuration,
    totalPrice: services.reduce((sum, service) => sum + service.price, 0),
  };
  const { error } = await supabase.rpc('update_booking_services', {
    p_id: input.id, p_services: payload.services, p_total_duration: payload.totalDuration,
    p_operational_duration: payload.operationalDuration, p_total_price: payload.totalPrice,
  });
  if (error) {
    const status = error.code === '23P01' ? 409 : error.code === 'P0002' ? 404 : 400;
    return sendJson(res, status, { error: error.message || 'Não foi possível salvar.' });
  }
  return sendJson(res, 200, { ok: true, ...payload });
}

// GET: horários livres para o agendamento manual. POST: cria o agendamento. PATCH: edita os serviços.
export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  const auth = await requireTeam(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor de reservas não configurado.' });
  if (req.method === 'PATCH') return editServices(supabase, parseBody(req), res);

  const input = req.method === 'GET'
    ? { dateKey: String(req.query?.date || ''), professional: String(req.query?.professional || ''),
        serviceIds: String(req.query?.services || '').split(',').filter(Boolean).map(Number) }
    : parseBody(req);
  if (!input || typeof input !== 'object') return sendJson(res, 400, { error: 'Dados inválidos.' });
  const services = pickServices(input.serviceIds);
  if (!services) return sendJson(res, 400, { error: 'Selecione pelo menos um serviço válido.' });
  const professional = String(input.professional || '').trim().slice(0, 80);
  if (!professional) return sendJson(res, 400, { error: 'Escolha o profissional.' });
  if (!isDateKey(input.dateKey) || input.dateKey < localNow().dateKey) {
    return sendJson(res, 400, { error: 'Data inválida ou anterior a hoje.' });
  }

  // Domingo e segunda o salão fecha: nem a equipe marca.
  if (!isOpenDay(input.dateKey)) {
    if (req.method === 'GET') return sendJson(res, 200, { slots: [], closed: true });
    return sendJson(res, 400, { error: 'O salão não abre neste dia (domingo e segunda).' });
  }

  let day;
  try {
    day = await teamDay(supabase, input.dateKey);
  } catch (error) {
    return sendJson(res, 503, { error: error.message });
  }
  const slots = slotsFor({ dateKey: input.dateKey, professional, services, day });
  if (req.method === 'GET') return sendJson(res, 200, { slots });

  if (!slots.includes(input.timeSlot)) return sendJson(res, 400, { error: 'Este horário não está disponível para este profissional.' });
  const { data: client, error } = await supabase.from('clients').select('*').eq('id', input.clientId).maybeSingle();
  if (error || !client) return sendJson(res, 400, { error: 'Selecione um cliente cadastrado.' });

  const { commercialDuration, operationalDuration } = getDurationTotals(services);
  const body = {
    services: services.map(({ id, name, duration, operationalDuration: durationOperational, price }) =>
      ({ id, name, duration, operationalDuration: durationOperational, price })),
    date: `${input.dateKey}T12:00:00`, dateKey: input.dateKey, timeSlot: input.timeSlot,
    totalDuration: commercialDuration, operationalDuration,
    totalPrice: services.reduce((sum, service) => sum + service.price, 0),
    professional,
    client: { name: client.name, phone: client.phone, email: client.email, notes: client.notes, birthdate: client.birthdate },
  };
  return createBooking(body, res, { rpcName: 'create_team_booking' });
}

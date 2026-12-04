import { addDaysToKey, isOpenDay, localNow } from '../src/server/agentUtils.js';
import { SERVICES } from '../src/utils/constants.js';
import { getAvailableSlots } from '../src/utils/availability.js';
import { getDurationTotals, normalizeServicesForBooking } from '../src/utils/bookingDuration.js';
import crypto from 'node:crypto';
import { getCalendarConfig, isCalendarConfigured, upsertCalendarEvent } from './_calendar.js';
import { getAdminClient, parseBody, publicBookingFromRow, sendJson } from '../src/server/supabaseServer.js';

const MAX_SERVICES = 10;
const BOOKING_HORIZON_DAYS = 60;

function validDateKey(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function validBookingBody(body) {
  const client = body?.client || {};
  return Boolean(
    Array.isArray(body?.services) &&
    body.services.length > 0 &&
    body.services.length <= MAX_SERVICES &&
    validDateKey(body.dateKey) &&
    Number.isInteger(body.timeSlot) &&
    Number.isInteger(body.totalDuration) &&
    Number.isInteger(body.operationalDuration) &&
    Number.isInteger(body.totalPrice) &&
    String(client.name || '').trim().length >= 2 &&
    /^[0-9()+ .-]{8,20}$/.test(String(client.phone || '').trim()),
  );
}

function safeCalendarError(error) {
  return String(error?.message || 'Falha de sincronização com o calendário.')
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function result(status, payload) {
  return { status, payload };
}

export async function createBookingRecord(body, { rpcName = 'create_public_booking_v2' } = {}) {
  if (!validBookingBody(body)) return result(400, { error: 'Dados de agendamento inválidos.' });

  // Site e Vicky: o servidor não confia no navegador (A6). Serviços, preço e duração saem do catálogo;
  // data no passado, dia fechado ou fora do expediente são recusados (horário de Fortaleza).
  if (rpcName === 'create_public_booking_v2') {
    const local = localNow();
    if (body.dateKey < local.dateKey || (body.dateKey === local.dateKey && body.timeSlot <= local.minutes)) {
      return result(400, { error: 'Esse horário já passou. Escolha outro.' });
    }
    if (body.dateKey > addDaysToKey(local.dateKey, BOOKING_HORIZON_DAYS)) {
      return result(400, { error: 'Só agendamos até 60 dias à frente.' });
    }
    const catalog = body.services.map((item) => SERVICES.find((service) => service.id === Number(item?.id)));
    if (catalog.some((service) => !service) || new Set(catalog.map((s) => s.id)).size !== catalog.length) {
      return result(400, { error: 'Serviço inválido.' });
    }
    const { commercialDuration, operationalDuration } = getDurationTotals(catalog);
    if (!isOpenDay(body.dateKey)) return result(400, { error: 'O salão não abre neste dia.' });
    const grid = getAvailableSlots({ date: new Date(`${body.dateKey}T12:00:00Z`), totalDuration: commercialDuration, services: catalog });
    if (!grid.includes(body.timeSlot)) return result(400, { error: 'Horário fora do expediente.' });
    body = {
      ...body,
      services: normalizeServicesForBooking(catalog),
      totalDuration: commercialDuration,
      operationalDuration,
      totalPrice: catalog.reduce((sum, service) => sum + service.price, 0),
    };
  }

  const supabase = getAdminClient();
  if (!supabase) return result(503, { error: 'Servidor de reservas não configurado.' });

  const config = getCalendarConfig();
  if (config.required && !isCalendarConfigured(config)) {
    return result(503, { error: 'Agenda automática ainda não foi configurada no servidor.', required: true });
  }

  const bookingId = crypto.randomUUID();
  const rpc = await supabase.rpc(rpcName, {
    p_id: bookingId,
    p_services: body.services,
    p_date: body.date,
    p_date_key: body.dateKey,
    p_time_slot: body.timeSlot,
    p_total_duration: body.totalDuration,
    p_operational_duration: body.operationalDuration,
    p_total_price: body.totalPrice,
    p_client_name: body.client.name,
    p_client_phone: body.client.phone,
    p_client_email: body.client.email || null,
    p_client_notes: body.client.notes || null,
    p_client_birthdate: body.client.birthdate || null,
    p_professional_name: body.professional || null,
  });

  if (rpc.error) {
    const status = rpc.error.code === '23P01' ? 409 : 400;
    return result(status, { error: rpc.error.message || 'Não foi possível reservar este horário.' });
  }

  const rowResult = await supabase.from('bookings').select('*').eq('id', bookingId).limit(1).maybeSingle();
  if (rowResult.error || !rowResult.data) return result(500, { error: 'Reserva criada, mas não foi possível carregar o resultado.' });

  // Cadastro pelo WhatsApp: preserva dados já registrados pela equipe.
  const digits = String(body.client.phone).replace(/\D/g, '');
  if (/^[0-9]{10,11}$/.test(digits)) {
    const { error: clientError } = await supabase.from('clients').upsert({
      phone_digits: digits,
      phone: body.client.phone,
      name: body.client.name.trim(),
      email: body.client.email || null,
      birthdate: body.client.birthdate || null,
      notes: body.client.notes || null,
    }, { onConflict: 'phone_digits', ignoreDuplicates: true });
    if (clientError) console.error('Falha ao vincular cadastro ao WhatsApp:', clientError.message);
  }

  let row = rowResult.data;
  if (isCalendarConfigured(config)) {
    try {
      const event = await upsertCalendarEvent(publicBookingFromRow(row), config);
      const updated = await supabase.from('bookings').update({
        google_calendar_id: config.calendarId,
        google_event_id: event.id,
        calendar_sync_status: 'synced',
        calendar_sync_error: null,
        calendar_synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq('id', bookingId).select('*').limit(1).maybeSingle();
      if (updated.error || !updated.data) return result(500, { error: 'Reserva criada, mas não foi possível registrar a sincronização.' });
      row = updated.data;
    } catch (error) {
      const message = safeCalendarError(error);
      await supabase.from('bookings').update({
        calendar_sync_status: 'failed',
        calendar_sync_error: message,
        updated_at: new Date().toISOString(),
      }).eq('id', bookingId);
      if (config.required) {
        await supabase.from('bookings').update({
          status: 'cancelled',
          updated_at: new Date().toISOString(),
        }).eq('id', bookingId);
        return result(503, { error: 'Não foi possível confirmar o horário no Google Calendar.' });
      }
    }
  }

  const booking = publicBookingFromRow(row);
  return result(201, {
    booking,
    calendarSyncStatus: booking.calendarSyncStatus,
    calendarConfigured: isCalendarConfigured(config),
  });
}

export async function createBooking(body, res, options) {
  const { status, payload } = await createBookingRecord(body, options);
  return sendJson(res, status, payload);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  return createBooking(parseBody(req), res);
}

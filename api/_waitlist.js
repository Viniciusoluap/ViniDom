import { SERVICES, STAFF } from '../src/utils/constants.js';
import { getTeamSlots } from '../src/utils/availability.js';
import { getDurationTotals, normalizeServicesForBooking } from '../src/utils/bookingDuration.js';
import {
  addDaysToKey, firstName, formatKeyShort, isOpenDay, localNow, maskPhone, minutesToHHMM,
  normalizePhoneDigits, weekdayName,
} from '../src/server/agentUtils.js';
import { createBookingRecord } from './bookings.js';
import { getCalendarBusySlots, getCalendarConfig, isCalendarConfigured } from './_calendar.js';
import { AGENT_DEFAULTS, getAgentSettings, logAgentMessage } from './_whatsapp.js';
import { channelReady, getChannel, sendMessages } from './_channel.js';

// Lista de espera ("agenda paralela").
// Vaga aberta (cancelamento ou "Faltou", capturada por gatilho no banco) → oferece a um cliente por vez,
// por ordem de entrada na lista; ele tem OFFER_MINUTES para responder SIM. Sem resposta ou NÃO, vai para o próximo.
// Com SIM, o horário é agendado na agenda do profissional da vaga e o número de avisos do salão é avisado.
export const OFFER_MINUTES = 20;
const LEAD_MINUTES = 30; // não oferece vaga que começa em menos de 30 min
const SEND_FROM = 7; // ofertas só das 7h às 20h (horário local); vaga aberta fora disso espera até as 7h
const SEND_UNTIL = 20;

const normalizeName = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const sameProfessional = (a, b) => normalizeName(a).split(' ')[0] === normalizeName(b).split(' ')[0];

export function resolveServices(stored) {
  const list = (Array.isArray(stored) ? stored : [])
    .map((item) => SERVICES.find((s) => s.id === Number(typeof item === 'object' ? item?.id : item)))
    .filter(Boolean);
  return list.length ? list : null;
}

export const servicesLabel = (stored) => (Array.isArray(stored) ? stored : []).map((s) => s?.name).filter(Boolean).join(' + ');

export function describeSlot(dateKey, timeSlot) {
  return `${weekdayName(dateKey)} ${formatKeyShort(dateKey)} às ${minutesToHHMM(timeSlot)}`;
}

// Primeiro horário livre do profissional que começa dentro da janela liberada.
export function findSlotInOpening({ opening, duration, professional, dayBookings, externalBusy = [], notBefore = -1 }) {
  const slots = getTeamSlots({ duration, professional, dayBookings, externalBusy, notBefore });
  return slots.find((slot) => slot >= opening.time_slot && slot < opening.time_slot + opening.duration) ?? null;
}

export function offerMessage({ name, dateKey, timeSlot, professional, services }) {
  const who = firstName(name) || name || '';
  return `Oi${who ? `, ${who}` : ''}! Abriu um horário ${describeSlot(dateKey, timeSlot)} com ${firstName(professional) || professional} (${services}). `
    + `Quer ficar com ele? Responda SIM ou NÃO em até ${OFFER_MINUTES} minutos.`;
}

async function loadDay(supabase, dateKey) {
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
  if (isCalendarConfigured(config)) externalBusy = await getCalendarBusySlots(dateKey, config).catch(() => []);
  return { dayBookings, externalBusy };
}

async function notifyOwner(supabase, settings, channel, text, values) {
  const ownerDigits = normalizePhoneDigits(settings.ownerPhone || AGENT_DEFAULTS.ownerPhone);
  if (!ownerDigits || !channelReady(channel)) return;
  try {
    const [result] = await sendMessages(channel, [{
      phoneDigits: ownerDigits, name: 'Vinicius', message: text, template: { kind: 'aviso_equipe', values },
    }]);
    if (!result?.ok) console.error('[waitlist] Aviso ao salão não enviado:', result?.error);
  } catch (error) {
    console.error('[waitlist] Falha ao avisar o salão:', error.message);
  }
}

// Tenta oferecer a vaga ao próximo da fila. Devolve true se uma oferta ficou pendente.
async function offerOpening(supabase, opening, { channel, now }) {
  const [{ data: entries }, { data: tried }] = await Promise.all([
    supabase.from('waitlist_entries').select('*').eq('date_key', opening.date_key).eq('status', 'waiting')
      .order('created_at', { ascending: true }).limit(50),
    supabase.from('waitlist_offers').select('entry_id').eq('opening_id', opening.id),
  ]);
  const skip = new Set((tried || []).map((row) => row.entry_id));
  const candidates = (entries || []).filter((entry) => !skip.has(entry.id));
  if (!candidates.length) return false;

  const local = localNow(now);
  const day = await loadDay(supabase, opening.date_key);
  const notBefore = opening.date_key === local.dateKey ? local.minutes + LEAD_MINUTES - 1 : -1;

  for (const entry of candidates) {
    if (entry.professional_name && opening.professional_name && !sameProfessional(entry.professional_name, opening.professional_name)) continue;
    const services = resolveServices(entry.services);
    if (!services) continue;
    const professional = opening.professional_name || entry.professional_name || STAFF[0]?.name;
    const { operationalDuration } = getDurationTotals(services);
    const timeSlot = findSlotInOpening({ opening, duration: operationalDuration, professional, ...day, notBefore });
    if (timeSlot === null) continue;

    const { data: offer, error } = await supabase.from('waitlist_offers').insert({
      opening_id: opening.id, entry_id: entry.id, date_key: opening.date_key, time_slot: timeSlot,
      professional_name: professional, expires_at: new Date(now + OFFER_MINUTES * 60_000).toISOString(),
    }).select('id').single();
    if (error) return true; // outra execução já está oferecendo esta vaga

    const message = offerMessage({ name: entry.client_name, dateKey: opening.date_key, timeSlot, professional, services: servicesLabel(entry.services) });
    let ok = false;
    try {
      const [result] = await sendMessages(channel, [{
        phoneDigits: entry.phone_digits, name: entry.client_name, message,
      }]);
      ok = Boolean(result?.ok);
    } catch (sendError) {
      console.error('[waitlist] Falha ao enviar oferta:', sendError.message);
    }
    if (!ok) {
      await supabase.from('waitlist_offers').update({ status: 'failed', responded_at: new Date(now).toISOString() }).eq('id', offer.id);
      continue;
    }
    await supabase.from('waitlist_entries').update({ status: 'offered', updated_at: new Date(now).toISOString() }).eq('id', entry.id);
    await logAgentMessage(supabase, { chatJid: entry.chat_jid, phoneDigits: entry.phone_digits, role: 'assistant', source: 'auto', content: message });
    return true;
  }
  return false;
}

// Roda a fila: vence ofertas sem resposta, encerra listas de dias passados e oferece vagas pendentes.
export async function processWaitlist(supabase, { now = Date.now(), settings = null } = {}) {
  const local = localNow(now);
  const nowIso = new Date(now).toISOString();
  const summary = { expired: 0, offered: 0, exhausted: 0, skipped: 0 };

  const { data: expired } = await supabase.from('waitlist_offers')
    .update({ status: 'expired', responded_at: nowIso })
    .eq('status', 'pending').lt('expires_at', nowIso)
    .select('entry_id, opening_id');
  for (const row of expired || []) {
    summary.expired += 1;
    await supabase.from('waitlist_entries').update({ status: 'waiting', updated_at: nowIso }).eq('id', row.entry_id).eq('status', 'offered');
    await supabase.from('waitlist_openings').update({ status: 'pending' }).eq('id', row.opening_id).eq('status', 'offering');
  }

  await supabase.from('waitlist_entries').update({ status: 'expired', updated_at: nowIso })
    .in('status', ['waiting', 'offered']).lt('date_key', local.dateKey);
  await supabase.from('waitlist_openings').update({ status: 'skipped', processed_at: nowIso })
    .eq('status', 'pending').lt('date_key', local.dateKey);

  if (local.minutes < SEND_FROM * 60 || local.minutes >= SEND_UNTIL * 60) return summary;

  const { data: openings } = await supabase.from('waitlist_openings').select('*')
    .eq('status', 'pending').order('created_at', { ascending: true }).limit(20);
  if (!openings?.length) return summary;

  const agentSettings = settings && Object.keys(settings).length ? settings : await getAgentSettings(supabase);
  const channel = await getChannel(supabase, agentSettings, { purpose: 'reminders' });
  if (!channelReady(channel)) return summary;

  for (const opening of openings) {
    const tooLate = opening.date_key === local.dateKey && opening.time_slot + opening.duration <= local.minutes + LEAD_MINUTES;
    if (tooLate || !isOpenDay(opening.date_key)) {
      await supabase.from('waitlist_openings').update({ status: 'skipped', processed_at: nowIso }).eq('id', opening.id);
      summary.skipped += 1;
      continue;
    }
    const { data: claimed } = await supabase.from('waitlist_openings').update({ status: 'offering' })
      .eq('id', opening.id).eq('status', 'pending').select('id');
    if (!claimed?.length) continue;
    try {
      if (await offerOpening(supabase, opening, { channel, now })) {
        summary.offered += 1;
      } else {
        await supabase.from('waitlist_openings').update({ status: 'exhausted', processed_at: nowIso }).eq('id', opening.id);
        summary.exhausted += 1;
      }
    } catch (error) {
      console.error('[waitlist] Falha ao processar vaga', opening.id, error.message);
      await supabase.from('waitlist_openings').update({ status: 'pending' }).eq('id', opening.id).eq('status', 'offering');
    }
  }
  return summary;
}

// Processa sem deixar um erro da fila atrapalhar quem chamou (cancelamento, cron, painel).
export async function processWaitlistSafely(supabase, options) {
  try {
    return await processWaitlist(supabase, options);
  } catch (error) {
    console.error('[waitlist] Falha ao processar a lista de espera:', error.message);
    return null;
  }
}

export async function joinWaitlist(supabase, { phoneDigits, chatJid, name, dateKey, services, professional, notes, now = Date.now() }) {
  const local = localNow(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return { error: 'Data inválida. Use AAAA-MM-DD.' };
  if (dateKey < local.dateKey) return { error: 'Essa data já passou.' };
  if (dateKey > addDaysToKey(local.dateKey, 60)) return { error: 'Só aceitamos lista de espera até 60 dias à frente.' };
  if (!isOpenDay(dateKey)) return { error: 'O salão não abre nesse dia.' };
  const row = {
    phone_digits: phoneDigits,
    chat_jid: chatJid || null,
    client_name: String(name || '').trim().slice(0, 80),
    date_key: dateKey,
    services: normalizeServicesForBooking(services).map((s) => ({ id: s.id, name: s.name })),
    professional_name: professional || null,
    notes: notes ? String(notes).trim().slice(0, 200) : null,
    updated_at: new Date(now).toISOString(),
  };
  const { data: existing } = await supabase.from('waitlist_entries').select('id')
    .eq('phone_digits', phoneDigits).eq('date_key', dateKey).in('status', ['waiting', 'offered']).maybeSingle();
  const result = existing
    ? await supabase.from('waitlist_entries').update(row).eq('id', existing.id).select('id').single()
    : await supabase.from('waitlist_entries').insert(row).select('id').single();
  if (result.error) return { error: 'Não foi possível registrar na lista de espera agora.' };
  return { id: result.data.id, updated: Boolean(existing) };
}

export async function leaveWaitlist(supabase, { entryId, phoneDigits = null, now = Date.now() }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(entryId || ''))) return false;
  let query = supabase.from('waitlist_entries').update({ status: 'cancelled', updated_at: new Date(now).toISOString() })
    .eq('id', entryId).in('status', ['waiting', 'offered']);
  if (phoneDigits) query = query.eq('phone_digits', phoneDigits);
  const { data } = await query.select('id');
  if (!data?.length) return false;
  // Se havia oferta pendente para ele, passa a vaga adiante.
  const { data: offers } = await supabase.from('waitlist_offers').update({ status: 'declined', responded_at: new Date(now).toISOString() })
    .eq('entry_id', entryId).eq('status', 'pending').select('opening_id');
  for (const offer of offers || []) {
    await supabase.from('waitlist_openings').update({ status: 'pending' }).eq('id', offer.opening_id).eq('status', 'offering');
  }
  return true;
}

// Para a Vicky: listas e ofertas do cliente desta conversa.
export async function waitlistContext(supabase, phoneDigits, now = Date.now()) {
  if (!phoneDigits) return [];
  const today = localNow(now).dateKey;
  const { data: entries } = await supabase.from('waitlist_entries').select('id, date_key, services, professional_name, status')
    .eq('phone_digits', phoneDigits).in('status', ['waiting', 'offered']).gte('date_key', today).order('date_key');
  const lines = [];
  for (const entry of entries || []) {
    lines.push(`- lista de espera id ${entry.id}: ${weekdayName(entry.date_key)} ${formatKeyShort(entry.date_key)} (${servicesLabel(entry.services)})${entry.professional_name ? ` com ${entry.professional_name}` : ''}`);
  }
  const ids = (entries || []).map((e) => e.id);
  if (ids.length) {
    const { data: offers } = await supabase.from('waitlist_offers').select('id, date_key, time_slot, professional_name, expires_at')
      .in('entry_id', ids).eq('status', 'pending').gt('expires_at', new Date(now).toISOString());
    for (const offer of offers || []) {
      const expires = minutesToHHMM(localNow(new Date(offer.expires_at).getTime()).minutes);
      lines.push(`- OFERTA DE ENCAIXE PENDENTE id ${offer.id}: ${describeSlot(offer.date_key, offer.time_slot)} com ${offer.professional_name} — vale até ${expires}`);
    }
  }
  return lines;
}

// Resposta do cliente à oferta (SIM agenda; NÃO passa para o próximo da fila).
export async function respondOffer(supabase, { offerId, phoneDigits, accept, now = Date.now(), settings = null }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(offerId || ''))) return 'Oferta não encontrada.';
  const { data: offer } = await supabase.from('waitlist_offers').select('*').eq('id', offerId).maybeSingle();
  if (!offer) return 'Oferta não encontrada.';
  const { data: entry } = await supabase.from('waitlist_entries').select('*').eq('id', offer.entry_id).maybeSingle();
  if (!entry || entry.phone_digits !== phoneDigits) return 'Oferta não encontrada para este cliente.';
  const nowIso = new Date(now).toISOString();
  if (offer.status !== 'pending' || new Date(offer.expires_at).getTime() < now) {
    return 'Essa vaga não está mais disponível: o prazo passou e ela foi oferecida a outra pessoa. O cliente continua na lista de espera.';
  }

  const reopen = async (offerStatus) => {
    await supabase.from('waitlist_offers').update({ status: offerStatus, responded_at: nowIso }).eq('id', offer.id);
    await supabase.from('waitlist_entries').update({ status: 'waiting', updated_at: nowIso }).eq('id', entry.id).eq('status', 'offered');
    await supabase.from('waitlist_openings').update({ status: 'pending' }).eq('id', offer.opening_id).eq('status', 'offering');
    await processWaitlistSafely(supabase, { now, settings });
  };

  if (!accept) {
    await reopen('declined');
    return 'Recusado. O cliente continua na lista de espera desse dia.';
  }

  const services = resolveServices(entry.services);
  if (!services) return 'Serviço inválido na lista de espera. Use chamar_vinicius.';
  const { commercialDuration, operationalDuration } = getDurationTotals(services);
  const { status, payload } = await createBookingRecord({
    services: normalizeServicesForBooking(services),
    date: `${offer.date_key}T03:00:00.000Z`,
    dateKey: offer.date_key,
    timeSlot: offer.time_slot,
    totalDuration: commercialDuration,
    operationalDuration,
    totalPrice: services.reduce((sum, s) => sum + s.price, 0),
    professional: offer.professional_name,
    client: { name: entry.client_name, phone: maskPhone(entry.phone_digits), notes: 'Encaixe da lista de espera (WhatsApp)' },
  }, { rpcName: 'create_team_booking' });
  if (status === 409) {
    await reopen('failed');
    return 'Esse horário acabou de ser ocupado. O cliente continua na lista de espera.';
  }
  if (status !== 201) return `Não foi possível agendar: ${payload?.error || 'erro desconhecido'}.`;

  const bookingId = payload.booking.id;
  await supabase.from('waitlist_offers').update({ status: 'accepted', responded_at: nowIso, booking_id: bookingId }).eq('id', offer.id);
  await supabase.from('waitlist_entries').update({ status: 'booked', booking_id: bookingId, updated_at: nowIso }).eq('id', entry.id);
  const { data: opening } = await supabase.from('waitlist_openings').update({ status: 'filled', processed_at: nowIso })
    .eq('id', offer.opening_id).select('client_name, reason').maybeSingle();

  const agentSettings = settings && Object.keys(settings).length ? settings : await getAgentSettings(supabase);
  const channel = await getChannel(supabase, agentSettings, { purpose: 'reminders' });
  const who = `${entry.client_name} • ${maskPhone(entry.phone_digits)}`;
  const slot = `${describeSlot(offer.date_key, offer.time_slot)} com ${offer.professional_name} (${servicesLabel(entry.services)})`;
  const vaga = opening?.client_name ? `na vaga de ${opening.client_name} (${opening.reason === 'no_show' ? 'faltou' : 'cancelou'})` : 'em uma vaga liberada';
  await notifyOwner(supabase, agentSettings, channel,
    `✅ Encaixe da lista de espera\n${who}\nentrou ${slot}\n${vaga}. A agenda já foi atualizada.`,
    [who, `encaixe da lista de espera: ${slot}, ${vaga}. A agenda já foi atualizada`]);

  return `Encaixe agendado (id ${bookingId}): ${slot}.`;
}

import { addDaysToKey, isOpenDay, localNow } from '../src/server/agentUtils.js';
import { BOOKING_BUFFER } from '../src/utils/constants.js';

// Séries de agendamentos: almoço/pausas ("pause") e horário fixo de cliente fiel ("client").
// Cada série gera agendamentos comuns (bookings.series_id) até um horizonte que se renova sozinho.
export const RECURRENCES = ['once', 'daily', 'weekly', 'biweekly', 'monthly'];
export const HORIZON_DAYS = { pause: 90, client: 60 };
const MAX_PER_RUN = 120;

const isDateKey = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// Datas da série entre fromKey e toKey (inclusive). "daily" pula os dias em que o salão fecha.
export function occurrenceDates(series, fromKey, toKey) {
  const start = series.start_date;
  if (!isDateKey(start) || !isDateKey(fromKey) || !isDateKey(toKey) || fromKey > toKey) return [];
  const dates = [];
  const push = (key) => { if (key >= fromKey && key <= toKey && key >= start) dates.push(key); };
  switch (series.recurrence) {
    case 'once':
      push(start);
      break;
    case 'daily': {
      for (let key = start > fromKey ? start : fromKey; key <= toKey; key = addDaysToKey(key, 1)) {
        if (isOpenDay(key)) push(key);
      }
      break;
    }
    case 'weekly':
    case 'biweekly': {
      const step = series.recurrence === 'weekly' ? 7 : 14;
      for (let key = start; key <= toKey; key = addDaysToKey(key, step)) push(key);
      break;
    }
    case 'monthly': {
      const [y, m, d] = start.split('-').map(Number);
      for (let i = 0; i < 36; i += 1) {
        const year = y + Math.floor((m - 1 + i) / 12);
        const month = ((m - 1 + i) % 12) + 1;
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        if (d > lastDay) continue; // mês sem esse dia (ex.: 31): pula
        const key = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (key > toKey) break;
        push(key);
      }
      break;
    }
    default:
      break;
  }
  return dates;
}

// Até quando gerar agora: data final ou o horizonte da série, o que vier antes.
export function generationLimit(series, today) {
  const horizon = addDaysToKey(today, HORIZON_DAYS[series.kind] || 60);
  if (series.recurrence === 'once') return series.start_date;
  return series.end_date && series.end_date < horizon ? series.end_date : horizon;
}

const durationOf = (row) => row.operational_duration || (row.total_duration === 90 ? 120 : row.total_duration) || 0;

// Conflita com algum agendamento do dia? Só a agenda do próprio profissional conta (M5);
// bloqueios sem profissional valem para todos. Clientes respeitam o intervalo de 10 min.
export function conflicts(dayBookings, series) {
  const gap = series.kind === 'client' ? BOOKING_BUFFER : 0;
  const relevant = series.professional_name
    ? dayBookings.filter((row) => !row.professional_name || row.professional_name === series.professional_name)
    : dayBookings;
  const start = series.time_slot;
  const end = series.time_slot + series.duration;
  return relevant.some((row) => row.status !== 'cancelled' && row.status !== 'no_show'
    && start < row.time_slot + durationOf(row) + gap
    && row.time_slot < end + gap);
}

export function bookingFromSeries(series, dateKey) {
  const price = (series.services || []).reduce((sum, service) => sum + (Number(service.price) || 0), 0);
  const commercial = (series.services || []).reduce((sum, service) => sum + (Number(service.duration) || 0), 0);
  return {
    services: series.services,
    date: `${dateKey}T12:00:00`,
    date_key: dateKey,
    time_slot: series.time_slot,
    total_duration: series.kind === 'client' && commercial ? commercial : series.duration,
    operational_duration: series.duration,
    total_price: price,
    client_name: series.kind === 'pause' ? (series.label || 'Pausa') : series.client_name,
    client_phone: series.kind === 'pause' ? '' : (series.client_phone || ''),
    client_notes: series.kind === 'pause' ? 'Pausa da agenda' : 'Horário fixo (cliente fiel)',
    professional_name: series.professional_name || null,
    status: 'confirmed',
    calendar_sync_status: 'pending',
    series_id: series.id,
  };
}

// Cria os agendamentos que faltam da série. Devolve { created, skipped: [datas com horário ocupado] }.
export async function materializeSeries(supabase, series, now = Date.now()) {
  if (!series?.active) return { created: 0, skipped: [] };
  const today = localNow(now).dateKey;
  const resume = series.generated_until ? addDaysToKey(series.generated_until, 1) : series.start_date;
  const fromKey = resume > today ? resume : today;
  const toKey = generationLimit(series, today);
  const dates = occurrenceDates(series, fromKey, toKey).slice(0, MAX_PER_RUN);
  const result = { created: 0, skipped: [] };
  if (!dates.length) {
    if (toKey >= fromKey) await supabase.from('booking_series').update({ generated_until: toKey }).eq('id', series.id);
    return result;
  }

  const { data: existing, error } = await supabase.from('bookings')
    .select('date_key, time_slot, total_duration, operational_duration, status, series_id, professional_name')
    .in('date_key', dates).neq('status', 'cancelled');
  if (error) throw new Error(`Falha ao consultar a agenda: ${error.message}`);
  const byDay = new Map();
  for (const row of existing || []) {
    if (!byDay.has(row.date_key)) byDay.set(row.date_key, []);
    byDay.get(row.date_key).push(row);
  }

  const rows = [];
  for (const dateKey of dates) {
    const day = byDay.get(dateKey) || [];
    if (day.some((row) => row.series_id === series.id)) continue; // já gerado
    if (conflicts(day, series)) { result.skipped.push(dateKey); continue; }
    rows.push(bookingFromSeries(series, dateKey));
  }
  if (rows.length) {
    const { error: insertError } = await supabase.from('bookings').insert(rows);
    if (insertError) throw new Error(`Falha ao criar os agendamentos: ${insertError.message}`);
    result.created = rows.length;
  }
  const lastDone = dates.length < MAX_PER_RUN ? toKey : dates[dates.length - 1];
  // M5: guarda as datas puladas (horário ocupado) para o painel avisar, inclusive as da renovação automática.
  const keep = (series.skipped_dates || []).filter((key) => key >= today);
  const skippedDates = [...new Set([...keep, ...result.skipped])].sort().slice(0, 60);
  await supabase.from('booking_series').update({ generated_until: lastDone, skipped_dates: skippedDates }).eq('id', series.id);
  return result;
}

// Renova todas as séries ativas (roda no cron diário).
export async function extendAllSeries(supabase, now = Date.now()) {
  const { data, error } = await supabase.from('booking_series').select('*').eq('active', true).limit(500);
  if (error) throw new Error(error.message);
  const summary = { series: 0, created: 0, skipped: 0 };
  for (const series of data || []) {
    try {
      const out = await materializeSeries(supabase, series, now);
      summary.series += 1;
      summary.created += out.created;
      summary.skipped += out.skipped.length;
    } catch (err) {
      console.error('[series] Falha ao renovar série', series.id, err.message);
    }
  }
  return summary;
}

export function validateSeriesInput(input, { services }) {
  const kind = input?.kind;
  if (!['pause', 'client'].includes(kind)) return 'Tipo de série inválido.';
  if (!RECURRENCES.includes(input.recurrence)) return 'Recorrência inválida.';
  if (!isDateKey(input.startDate)) return 'Informe a data de início.';
  if (input.endDate && (!isDateKey(input.endDate) || input.endDate < input.startDate)) return 'A data final precisa ser depois do início.';
  const timeSlot = Number(input.timeSlot);
  const duration = Number(input.duration);
  if (!Number.isInteger(timeSlot) || timeSlot < 0 || timeSlot > 1439) return 'Horário inválido.';
  if (!Number.isInteger(duration) || duration < 10 || duration > 720) return 'Duração inválida.';
  if (timeSlot < 9 * 60 || timeSlot + duration > 19 * 60) return 'O horário precisa ficar entre 9h e 19h.';
  if (typeof input.professional !== 'string' || !input.professional.trim() || input.professional.length > 80) return 'Escolha o profissional.';
  if (kind === 'client') {
    if (String(input.clientName || '').trim().length < 2) return 'Informe o cliente.';
    if (!services.length) return 'Escolha ao menos um serviço.';
  }
  return null;
}

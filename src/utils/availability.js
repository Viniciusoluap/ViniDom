import { parseTimeToMinutes, getBusinessHoursForDate } from './dateFormatter.js';
import { BOOKING_BUFFER, SLOT_INTERVAL } from './constants.js';
import { getOperationalDuration } from './bookingDuration.js';

// notBefore: minutos do dia; horários que começam até aí ficam de fora (ex.: hoje, o que já passou).
export function getAvailableSlots({ date, totalDuration, services = [], bookedSlots = [], notBefore = -1 }) {
  const operationalDuration = services.length
    ? services.reduce((sum, service) => sum + getOperationalDuration(service), 0)
    : totalDuration;

  if (!date || !totalDuration || !operationalDuration) return [];

  const hours = getBusinessHoursForDate(date);
  if (!hours) return [];

  const open = parseTimeToMinutes(hours.open);
  const close = parseTimeToMinutes(hours.close);
  const lastStart = hours.lastStart ? parseTimeToMinutes(hours.lastStart) : null;
  const lunchStart = hours.lunch ? parseTimeToMinutes(hours.lunch.start) : null;
  const lunchEnd = hours.lunch ? parseTimeToMinutes(hours.lunch.end) : null;
  const slots = [];

  for (let timeSlot = open; timeSlot + operationalDuration <= close; timeSlot += SLOT_INTERVAL) {
    if (timeSlot <= notBefore) continue;
    if (lastStart !== null && timeSlot > lastStart) continue;
    if (lunchStart !== null && timeSlot < lunchEnd && timeSlot + operationalDuration > lunchStart) continue;

    // Exige BOOKING_BUFFER minutos livres antes e depois de cada atendimento já marcado.
    const overlapsBooking = bookedSlots.some((booking) => {
      const bookingEnd = booking.timeSlot + booking.totalDuration;
      return timeSlot < bookingEnd + BOOKING_BUFFER && timeSlot + operationalDuration + BOOKING_BUFFER > booking.timeSlot;
    });

    if (!overlapsBooking) slots.push(timeSlot);
  }

  return slots;
}

export async function loadAvailability({
  date,
  loadDatabaseSlots,
  loadCalendarSlots,
  isCurrent = () => true,
  onStatus = () => {},
}) {
  if (isCurrent()) onStatus({ status: 'loading', slots: [] });
  try {
    const [databaseSlots, calendarSlots] = await Promise.all([
      loadDatabaseSlots(date),
      loadCalendarSlots(date),
    ]);
    if (!isCurrent()) return { status: 'stale', slots: [] };
    const result = { status: 'success', slots: [...databaseSlots, ...calendarSlots] };
    onStatus(result);
    return result;
  } catch {
    if (!isCurrent()) return { status: 'stale', slots: [] };
    const result = { status: 'error', slots: [] };
    onStatus(result);
    return result;
  }
}

// Agenda manual da equipe: dia das 9h às 19h (nenhum horário começa às 19h), qualquer dia da semana,
// sem almoço fixo (almoço/pausas entram como bloqueios). Conflito só com a agenda do profissional
// escolhido; bloqueios sem profissional e eventos externos do Google valem para todos.
export const TEAM_DAY_START = 9 * 60;
export const TEAM_DAY_END = 19 * 60;

export function getTeamSlots({ duration, professional, dayBookings = [], externalBusy = [], notBefore = -1 }) {
  if (!duration || duration < 10) return [];
  const busy = [
    ...dayBookings.filter((b) => !b.professional || !professional || b.professional === professional),
    ...externalBusy,
  ];
  const slots = [];
  for (let timeSlot = TEAM_DAY_START; timeSlot + duration <= TEAM_DAY_END; timeSlot += SLOT_INTERVAL) {
    if (timeSlot <= notBefore) continue;
    const clash = busy.some((b) => timeSlot < b.timeSlot + b.totalDuration + BOOKING_BUFFER
      && timeSlot + duration + BOOKING_BUFFER > b.timeSlot);
    if (!clash) slots.push(timeSlot);
  }
  return slots;
}

// ── Disponibilidade por profissional (site e Vicky) ──
// bookedSlots: [{ timeSlot, totalDuration, professional? }]. Sem profissional (bloqueio geral ou evento
// do Google) ocupa todos.
export const ANY_PROFESSIONAL_ID = 'any';

export function busyForProfessional(bookedSlots = [], professional = null) {
  if (!professional) return bookedSlots;
  return bookedSlots.filter((b) => !b.professional || b.professional === professional);
}

export function getProfessionalSlots({ professional = null, professionals = [], bookedSlots = [], ...rest }) {
  if (professional) return getAvailableSlots({ ...rest, bookedSlots: busyForProfessional(bookedSlots, professional) });
  if (!professionals.length) return getAvailableSlots({ ...rest, bookedSlots });
  const all = new Set();
  for (const name of professionals) {
    for (const slot of getAvailableSlots({ ...rest, bookedSlots: busyForProfessional(bookedSlots, name) })) all.add(slot);
  }
  return [...all].sort((a, b) => a - b);
}

// "Qualquer profissional": o primeiro da lista que está livre nesse horário.
export function firstFreeProfessional({ timeSlot, professionals = [], bookedSlots = [], ...rest }) {
  return professionals.find((name) => getAvailableSlots({ ...rest, bookedSlots: busyForProfessional(bookedSlots, name) }).includes(timeSlot)) || null;
}

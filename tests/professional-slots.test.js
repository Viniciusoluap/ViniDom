import test from 'node:test';
import assert from 'node:assert/strict';
import { addDaysToKey, isOpenDay, localNow } from '../src/server/agentUtils.js';
import { SERVICES } from '../src/utils/constants.js';
import { firstFreeProfessional, getProfessionalSlots } from '../src/utils/availability.js';
import { executeTool, freeSlots } from '../api/_agent.js';

const NOW = Date.parse('2026-11-19T15:00:00Z');
let DAY = addDaysToKey(localNow(NOW).dateKey, 1);
while (!isOpenDay(DAY)) DAY = addDaysToKey(DAY, 1);
const CORTE = SERVICES[0];
const PROS = ['Vinicius Cavalcante', 'Cassiano'];
const date = new Date(`${DAY}T12:00:00Z`);

test('cliente do Vinicius não ocupa o horário do Cassiano', () => {
  const booked = [{ timeSlot: 600, totalDuration: 60, professional: 'Vinicius Cavalcante' }];
  const base = { date, totalDuration: CORTE.duration, services: [CORTE], bookedSlots: booked, professionals: PROS };
  assert.equal(getProfessionalSlots({ ...base, professional: 'Vinicius Cavalcante' }).includes(600), false);
  assert.equal(getProfessionalSlots({ ...base, professional: 'Cassiano' }).includes(600), true);
  // "Primeiro disponível" junta os dois e escolhe quem está livre.
  assert.equal(getProfessionalSlots({ ...base }).includes(600), true);
  assert.equal(firstFreeProfessional({ ...base, timeSlot: 600 }), 'Cassiano');
  // Bloqueio sem profissional (ou evento do Google) ocupa todos.
  const blocked = { ...base, bookedSlots: [{ timeSlot: 600, totalDuration: 60 }] };
  assert.equal(getProfessionalSlots({ ...blocked }).includes(600), false);
});

function fakeSupabase(bookings) {
  const builder = {
    select: () => builder, eq: () => builder, neq: () => builder, not: () => builder, limit: () => builder,
    maybeSingle: async () => ({ data: null, error: null }),
    then: (resolve) => resolve({ data: bookings, error: null }),
  };
  return { from: () => builder };
}

test('Vicky: ver_horarios por profissional e agendar com "tanto faz" escolhe quem está livre', async () => {
  const supabase = fakeSupabase([{ time_slot: 600, total_duration: 60, operational_duration: 60, professional_name: 'Vinicius Cavalcante' }]);
  const vini = await freeSlots(supabase, DAY, [CORTE], NOW, { professional: 'Vinicius Cavalcante', professionals: PROS });
  const cass = await freeSlots(supabase, DAY, [CORTE], NOW, { professional: 'Cassiano', professionals: PROS });
  assert.equal(vini.slots.includes(600), false);
  assert.equal(cass.slots.includes(600), true);

  const ctx = { supabase, phoneDigits: '99981392210', now: NOW, professionals: PROS };
  const list = await executeTool('ver_horarios', { data: DAY, servicos: [CORTE.id], profissional: 'Cassiano' }, ctx);
  assert.match(list, /^Livres com Cassiano em .*10:00/);
  const viniList = await executeTool('ver_horarios', { data: DAY, servicos: [CORTE.id], profissional: 'Vinicius' }, ctx);
  assert.doesNotMatch(viniList, /10:00/);
});

test('A2: hoje, horários que já passaram não aparecem', () => {
  const base = { date, totalDuration: CORTE.duration, services: [CORTE], bookedSlots: [] };
  const all = getProfessionalSlots(base);
  const later = getProfessionalSlots({ ...base, notBefore: 14 * 60 });
  assert.ok(all.includes(600));
  assert.ok(!later.includes(600) && !later.includes(14 * 60));
  assert.ok(later.every((slot) => slot > 14 * 60));
});

test('A2: servidor recusa horário que já passou no agendamento público', async () => {
  const { createBookingRecord } = await import('../api/bookings.js');
  const today = localNow().dateKey;
  const body = { services: [CORTE], dateKey: addDaysToKey(today, -1), date: 'x', timeSlot: 600, totalDuration: 30, operationalDuration: 30, totalPrice: 80, client: { name: 'Teste', phone: '(99) 99999-0000' } };
  const out = await createBookingRecord(body);
  assert.equal(out.status, 400);
  assert.match(out.payload.error, /já passou/);
});

test('A6: agendamento público recusa serviço inválido, dia fechado e fora do expediente', async () => {
  const { createBookingRecord } = await import('../api/bookings.js');
  const today = localNow().dateKey;
  let open = addDaysToKey(today, 2); while (!isOpenDay(open)) open = addDaysToKey(open, 1);
  let closed = addDaysToKey(today, 2); while (isOpenDay(closed)) closed = addDaysToKey(closed, 1);
  const base = { services: [{ id: CORTE.id, price: 1 }], dateKey: open, date: 'x', timeSlot: 600, totalDuration: 5, operationalDuration: 5, totalPrice: 1,
    client: { name: 'Teste', phone: '(99) 99999-0000' } };
  assert.match((await createBookingRecord({ ...base, services: [{ id: 9999 }] })).payload.error, /Serviço inválido/);
  assert.match((await createBookingRecord({ ...base, dateKey: closed })).payload.error, /não abre/);
  assert.match((await createBookingRecord({ ...base, timeSlot: 22 * 60 })).payload.error, /fora do expediente/);
  // Dados válidos (preço falso de R$ 1 é ignorado): passa das validações e só para por falta de banco no teste.
  assert.equal((await createBookingRecord(base)).status, 503);
});

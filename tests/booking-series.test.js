import test from 'node:test';
import assert from 'node:assert/strict';
import { occurrenceDates, conflicts, generationLimit, bookingFromSeries } from '../api/_series.js';

test('semanal, quinzenal e mensal geram as datas certas', () => {
  const base = { start_date: '2026-12-01' };
  assert.deepEqual(occurrenceDates({ ...base, recurrence: 'weekly' }, '2026-12-01', '2026-12-22'),
    ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22']);
  assert.deepEqual(occurrenceDates({ ...base, recurrence: 'biweekly' }, '2026-12-05', '2026-12-31'),
    ['2026-12-15', '2026-12-29']);
  assert.deepEqual(occurrenceDates({ start_date: '2026-12-31', recurrence: 'monthly' }, '2026-12-01', '2027-03-31'),
    ['2026-12-31', '2027-01-31', '2027-03-31']);
  assert.deepEqual(occurrenceDates({ ...base, recurrence: 'once' }, '2026-12-01', '2027-01-01'), ['2026-12-01']);
});

test('diário pula os dias em que o salão fecha', () => {
  const dates = occurrenceDates({ start_date: '2026-12-05', recurrence: 'daily' }, '2026-12-05', '2026-12-09');
  assert.ok(!dates.includes('2026-12-06'), 'domingo fechado');
  assert.ok(!dates.includes('2026-12-07'), 'segunda fechada');
  assert.ok(dates.includes('2026-12-05') && dates.includes('2026-12-08'), 'sábado e terça abertos');
});

test('horizonte: pausa 90 dias, cliente 60, respeitando a data final', () => {
  assert.equal(generationLimit({ kind: 'pause', recurrence: 'weekly' }, '2026-12-01'), '2027-03-01');
  assert.equal(generationLimit({ kind: 'client', recurrence: 'weekly' }, '2026-12-01'), '2027-01-30');
  assert.equal(generationLimit({ kind: 'client', recurrence: 'weekly', end_date: '2026-12-20' }, '2026-12-01'), '2026-12-20');
});

test('conflitos: cliente respeita intervalo de 10 min; pausa só a agenda do profissional', () => {
  const day = [{ time_slot: 600, operational_duration: 60, status: 'confirmed', professional_name: 'Cassiano' }];
  assert.equal(conflicts(day, { kind: 'client', time_slot: 665, duration: 30 }), true);
  assert.equal(conflicts(day, { kind: 'client', time_slot: 670, duration: 30 }), false);
  assert.equal(conflicts(day, { kind: 'pause', professional_name: 'Vinicius Cavalcante', time_slot: 600, duration: 60 }), false);
  assert.equal(conflicts(day, { kind: 'pause', professional_name: 'Cassiano', time_slot: 630, duration: 60 }), true);
});

test('agendamento gerado pela série', () => {
  const row = bookingFromSeries({ id: 's1', kind: 'client', client_name: 'Ana', client_phone: '(99) 99999-0000',
    services: [{ id: 1, name: 'Corte Masculino', duration: 30, price: 80 }], time_slot: 600, duration: 30, professional_name: 'Cassiano' }, '2026-12-10');
  assert.equal(row.total_price, 80);
  assert.equal(row.series_id, 's1');
  assert.equal(row.date_key, '2026-12-10');
  assert.equal(row.client_name, 'Ana');
});

test('feed .ics: evento com fuso, profissional e texto escapado', async () => {
  const { buildIcs } = await import('../api/calendar-feed.js');
  const ics = buildIcs([{ id: 'b1', services: [{ name: 'Barba' }], date_key: '2026-12-03', time_slot: 600, operational_duration: 30,
    client_name: 'Ana; Souza', client_phone: '', professional_name: 'Cassiano', status: 'confirmed' }], { now: new Date('2026-12-01T00:00:00Z') });
  assert.match(ics, /DTSTART;TZID=America\/Fortaleza:20261203T100000/);
  assert.match(ics, /DTEND;TZID=America\/Fortaleza:20261203T103000/);
  assert.match(ics, /SUMMARY:Ana\\; Souza — Barba · Cassiano/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('M5: horário fixo de cliente só esbarra na agenda do próprio profissional', () => {
  const series = { kind: 'client', time_slot: 600, duration: 40, professional_name: 'Vinicius Cavalcante' };
  const outro = [{ time_slot: 600, total_duration: 40, status: 'confirmed', professional_name: 'Cassiano' }];
  const proprio = [{ time_slot: 600, total_duration: 40, status: 'confirmed', professional_name: 'Vinicius Cavalcante' }];
  const geral = [{ time_slot: 600, total_duration: 40, status: 'confirmed', professional_name: null }];
  assert.equal(conflicts(outro, series), false);
  assert.equal(conflicts(proprio, series), true);
  assert.equal(conflicts(geral, series), true);
});

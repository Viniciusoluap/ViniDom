import test from 'node:test';
import assert from 'node:assert/strict';
import { getTeamSlots, TEAM_DAY_END } from '../src/utils/availability.js';

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Agenda real de 03/12 (todos com Vinicius).
const day03 = [
  [600, 40], [660, 30], [690, 60], [840, 60], [910, 30], [960, 60], [1030, 30],
].map(([timeSlot, totalDuration]) => ({ timeSlot, totalDuration, professional: 'Vinicius Cavalcante' }));

test('dia cheio pela regra antiga ainda mostra horários reais da equipe (9h–19h, sem almoço fixo)', () => {
  const slots = getTeamSlots({ duration: 30, professional: 'Vinicius Cavalcante', dayBookings: day03 }).map(hhmm);
  assert.ok(slots.includes('09:00'));
  assert.ok(slots.includes('12:40'), 'depois do Jr Herbst (11:30–12:30) + 10 min');
  assert.ok(slots.includes('18:30'), 'último horário termina às 19h');
  assert.ok(!slots.includes('19:00'));
  assert.ok(!slots.includes('10:30'), 'respeita os 10 min depois das 10:00–10:40');
});

test('nenhum horário começa às 19h nem termina depois disso', () => {
  const slots = getTeamSlots({ duration: 60, professional: 'Cassiano' });
  assert.equal(slots[slots.length - 1], 18 * 60);
  assert.ok(slots.every((s) => s + 60 <= TEAM_DAY_END));
});

test('outro profissional fica livre; bloqueio sem profissional e evento externo valem para todos', () => {
  const cassiano = getTeamSlots({ duration: 60, professional: 'Cassiano', dayBookings: day03 });
  assert.ok(cassiano.includes(600), 'Cassiano livre às 10:00 enquanto Vinicius atende');
  const blocked = getTeamSlots({ duration: 60, professional: 'Cassiano', dayBookings: [{ timeSlot: 600, totalDuration: 60, professional: null }] });
  assert.ok(!blocked.includes(600));
  const external = getTeamSlots({ duration: 60, professional: 'Cassiano', externalBusy: [{ timeSlot: 600, totalDuration: 60 }] });
  assert.ok(!external.includes(600));
});

test('hoje: só horários depois de agora', () => {
  const slots = getTeamSlots({ duration: 30, professional: 'Cassiano', notBefore: 704 });
  assert.equal(slots[0], 710);
});

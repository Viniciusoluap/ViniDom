import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingCheckout } from '../src/utils/pendingCheckout.js';

const NOW = new Date(2026, 11, 4, 14, 0); // 04/12/2026 14:00 (horário local)
const svc = [{ name: 'Corte', price: 80 }];

test('lista só atendimentos que já terminaram e continuam confirmados', () => {
  const list = pendingCheckout([
    { id: 'a', status: 'confirmed', dateKey: '2026-12-02', timeSlot: 600, totalDuration: 30, services: svc },
    { id: 'b', status: 'attended', dateKey: '2026-12-02', timeSlot: 660, totalDuration: 30, services: svc },
    { id: 'c', status: 'confirmed', dateKey: '2026-12-04', timeSlot: 780, totalDuration: 30, services: svc }, // 13:00–13:30, já terminou
    { id: 'd', status: 'confirmed', dateKey: '2026-12-04', timeSlot: 820, totalDuration: 60, services: svc }, // 13:40–14:40, em andamento
    { id: 'e', status: 'confirmed', dateKey: '2026-12-05', timeSlot: 600, totalDuration: 30, services: svc },
    { id: 'f', status: 'confirmed', dateKey: '2026-12-01', timeSlot: 720, totalDuration: 60, services: [{ name: 'Bloqueio de horário', category: 'Bloqueio' }] },
    { id: 'g', status: 'cancelled', dateKey: '2026-12-01', timeSlot: 600, totalDuration: 30, services: svc },
    { id: 'h', status: 'confirmed', dateKey: '2026-12-01', timeSlot: 900, totalDuration: 30, services: svc },
  ], NOW);
  assert.deepEqual(list.map((b) => b.id), ['h', 'a', 'c']);
});

test('B4: valores com milhar e vírgula', async () => {
  const { parseMoney } = await import('../src/utils/money.js');
  assert.equal(parseMoney('1.234,56'), 1234.56);
  assert.equal(parseMoney('80,90'), 80.9);
  assert.equal(parseMoney('80.90'), 80.9);
  assert.equal(parseMoney('R$ 2.000'), 2000);
});

test('A5: limpeza dos dados de funcionário e despesa', async () => {
  const { cleanMember } = await import('../api/staff.js');
  const { cleanExpense } = await import('../api/expenses.js');
  assert.deepEqual(cleanMember({ name: ' Ana Paula ', email: 'ANA@X.COM', color: 'red' }),
    { name: 'Ana Paula', role: 'Profissional', color: '#1a1a2e', initials: 'AP', email: 'ana@x.com' });
  assert.equal(cleanExpense({ desc: 'Aluguel', value: 1500, month: 11, year: 2026 }).description, 'Aluguel');
  assert.equal(cleanExpense({ desc: 'x', value: -1, month: 1, year: 2026 }), null);
});

test('A7: atendimentos sobrepostos ficam lado a lado na visão Dia', async () => {
  const { dayLanes } = await import('../src/utils/dayLanes.js');
  const lanes = dayLanes([
    { id: 'a', timeSlot: 670, totalDuration: 60 },                       // 11:10–12:10
    { id: 'b', timeSlot: 720, totalDuration: 30, professional: 'Cassiano' }, // 12:00–12:30
    { id: 'c', timeSlot: 800, totalDuration: 30 },                       // sozinho
  ]);
  assert.deepEqual(lanes.a, { lane: 0, lanes: 2 });
  assert.deepEqual(lanes.b, { lane: 1, lanes: 2 });
  assert.deepEqual(lanes.c, { lane: 0, lanes: 1 });
});

test('B7: consulta de cliente devolve só o primeiro nome e limita tentativas', async () => {
  const { allowLookup, firstNameOnly } = await import('../api/client-lookup.js');
  assert.equal(firstNameOnly('Maria da Silva'), 'Maria');
  const results = Array.from({ length: 21 }, () => allowLookup('1.2.3.4', 1000));
  assert.equal(results.filter(Boolean).length, 20);
  assert.equal(allowLookup('1.2.3.4', 1000 + 11 * 60_000), true);
});

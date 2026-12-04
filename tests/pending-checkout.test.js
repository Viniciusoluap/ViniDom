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

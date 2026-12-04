import test from 'node:test';
import assert from 'node:assert/strict';
import { addDaysToKey, isOpenDay, localNow } from '../src/server/agentUtils.js';
import { SERVICES } from '../src/utils/constants.js';
import { SYSTEM_PROMPT, TOOLS } from '../api/_agent.js';
import {
  findSlotInOpening, joinWaitlist, leaveWaitlist, offerMessage, processWaitlist, resolveServices, respondOffer, waitlistContext,
} from '../api/_waitlist.js';

// 10h de Fortaleza (13:00 UTC).
const NOW = Date.parse('2026-11-19T13:00:00Z');
const TODAY = localNow(NOW).dateKey;
function nextOpenDay(fromKey) {
  let key = addDaysToKey(fromKey, 1);
  while (!isOpenDay(key)) key = addDaysToKey(key, 1);
  return key;
}
const DAY = nextOpenDay(TODAY);
const CORTE = SERVICES[0];

// Banco em memória com os filtros que o módulo usa.
function memoryDb(seed = {}) {
  const tables = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((row) => ({ ...row }))]));
  let seq = 0;
  const table = (name) => (tables[name] ||= []);
  const from = (name) => {
    const filters = [];
    let op = 'select';
    let payload = null;
    let returning = false;
    const match = (row) => filters.every((fn) => fn(row));
    const run = () => {
      const rows = table(name);
      if (op === 'insert') {
        const list = (Array.isArray(payload) ? payload : [payload]).map((row) => ({
          id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, status: name === 'waitlist_entries' ? 'waiting' : 'pending',
          created_at: new Date(NOW + seq).toISOString(), ...row,
        }));
        if (name === 'waitlist_offers' && list.some((r) => rows.some((x) => x.opening_id === r.opening_id && x.status === 'pending'))) {
          return { data: null, error: { message: 'duplicate' } };
        }
        rows.push(...list);
        return { data: list, error: null };
      }
      if (op === 'update') {
        const hit = rows.filter(match);
        hit.forEach((row) => Object.assign(row, payload));
        return { data: hit, error: null };
      }
      return { data: rows.filter(match), error: null };
    };
    const builder = {
      select: () => { returning = true; return builder; },
      insert: (value) => { op = 'insert'; payload = value; return builder; },
      update: (value) => { op = 'update'; payload = value; return builder; },
      upsert: (value) => { op = 'insert'; payload = value; return builder; },
      eq: (col, val) => { filters.push((r) => r[col] === val); return builder; },
      neq: (col, val) => { filters.push((r) => r[col] !== val); return builder; },
      in: (col, vals) => { filters.push((r) => vals.includes(r[col])); return builder; },
      lt: (col, val) => { filters.push((r) => r[col] < val); return builder; },
      gt: (col, val) => { filters.push((r) => r[col] > val); return builder; },
      gte: (col, val) => { filters.push((r) => r[col] >= val); return builder; },
      not: (col, _op, list) => { const vals = list.replace(/[()]/g, '').split(','); filters.push((r) => !vals.includes(r[col])); return builder; },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] || null, error }; },
      single: async () => { const { data, error } = run(); return { data: data?.[0] || null, error }; },
      then: (resolve, reject) => { try { const out = run(); resolve(returning || op === 'select' ? out : { error: out.error }); } catch (e) { reject(e); } },
    };
    return builder;
  };
  return { from, tables };
}

const SETTINGS = [
  { key: 'whatsapp_web', value: { serviceUrl: 'https://wa.test', serviceSecret: 'x' } },
  { key: 'agent', value: { ownerPhone: '99981162478', channel: 'web' } },
];

function mockFetch() {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(...body.recipients);
    return { ok: true, json: async () => ({ results: body.recipients.map(() => ({ ok: true })) }) };
  };
  return { sent, restore: () => { globalThis.fetch = original; } };
}

const opening = (extra = {}) => ({
  id: 'op-1', booking_id: null, date_key: DAY, time_slot: 600, duration: 40, professional_name: 'Vinicius',
  client_name: 'Beltrano', reason: 'cancelled', status: 'pending', ...extra,
});
const entry = (extra = {}) => ({
  id: `e-${extra.client_name || 'x'}`, phone_digits: '99981392210', client_name: 'Fulano', chat_jid: null, date_key: DAY,
  services: [{ id: CORTE.id, name: CORTE.name }], professional_name: null, status: 'waiting', created_at: '2026-11-18T10:00:00Z', ...extra,
});

test('acha o horário dentro da vaga liberada, respeitando a agenda do profissional', () => {
  const op = { time_slot: 600, duration: 60 };
  assert.equal(findSlotInOpening({ opening: op, duration: 40, professional: 'Vinicius', dayBookings: [] }), 600);
  // Cliente do Vinicius até 10:20 (+10 min de intervalo): o primeiro horário possível é 10:30.
  const busy = [{ timeSlot: 560, totalDuration: 40, professional: 'Vinicius' }];
  assert.equal(findSlotInOpening({ opening: op, duration: 40, professional: 'Vinicius', dayBookings: busy }), 610);
  // Agenda do outro profissional não atrapalha.
  assert.equal(findSlotInOpening({ opening: op, duration: 40, professional: 'Vinicius', dayBookings: [{ timeSlot: 600, totalDuration: 60, professional: 'Cassiano' }] }), 600);
  // Não cabe na janela.
  assert.equal(findSlotInOpening({ opening: op, duration: 40, professional: 'Vinicius', dayBookings: [{ timeSlot: 620, totalDuration: 200, professional: 'Vinicius' }] }), null);
});

test('mensagem da oferta pede SIM ou NÃO em até 20 minutos', () => {
  const text = offerMessage({ name: 'JOÃO SILVA', dateKey: DAY, timeSlot: 600, professional: 'Vinicius Costa', services: 'Corte' });
  assert.match(text, /^Oi, João! Abriu um horário .* às 10:00 com Vinicius \(Corte\)\. Quer ficar com ele\? Responda SIM ou NÃO em até 20 minutos\.$/);
  assert.equal(resolveServices([{ id: CORTE.id }])[0].name, CORTE.name);
  assert.equal(resolveServices([]), null);
});

test('às 7h a vaga que esperou a noite já é oferecida', async () => {
  const db = memoryDb({ integration_settings: SETTINGS, waitlist_openings: [opening()], waitlist_entries: [entry({ id: 'e-1' })], bookings: [] });
  const fetch = mockFetch();
  try {
    await processWaitlist(db, { now: Date.parse('2026-11-19T10:00:00Z') }); // 7h em Fortaleza
    assert.equal(fetch.sent.length, 1);
  } finally {
    fetch.restore();
  }
});

test('vaga aberta é oferecida ao primeiro da fila, um por vez', async () => {
  const db = memoryDb({
    integration_settings: SETTINGS,
    waitlist_openings: [opening()],
    waitlist_entries: [
      entry({ id: 'e-1', client_name: 'Primeiro', phone_digits: '99911111111', created_at: '2026-11-18T09:00:00Z' }),
      entry({ id: 'e-2', client_name: 'Segundo', phone_digits: '99922222222', created_at: '2026-11-18T10:00:00Z' }),
    ],
    bookings: [],
  });
  const fetch = mockFetch();
  try {
    const summary = await processWaitlist(db, { now: NOW });
    assert.equal(summary.offered, 1);
    assert.equal(fetch.sent.length, 1);
    assert.equal(fetch.sent[0].phone, '99911111111');
    assert.match(fetch.sent[0].message, /Responda SIM ou NÃO/);
    assert.equal(db.tables.waitlist_openings[0].status, 'offering');
    assert.equal(db.tables.waitlist_entries[0].status, 'offered');
    assert.equal(db.tables.waitlist_offers.length, 1);

    // Segunda execução dentro dos 20 min: ninguém mais recebe.
    await processWaitlist(db, { now: NOW + 5 * 60_000 });
    assert.equal(fetch.sent.length, 1);

    // Passaram 20 min sem resposta: vence e vai para o segundo.
    await processWaitlist(db, { now: NOW + 21 * 60_000 });
    assert.equal(db.tables.waitlist_offers[0].status, 'expired');
    assert.equal(db.tables.waitlist_entries[0].status, 'waiting');
    assert.equal(fetch.sent.length, 2);
    assert.equal(fetch.sent[1].phone, '99922222222');

    // O segundo recusa: ninguém mais na fila para esta vaga.
    const offerId = db.tables.waitlist_offers[1].id;
    const reply = await respondOffer(db, { offerId, phoneDigits: '99922222222', accept: false, now: NOW + 25 * 60_000 });
    assert.match(reply, /continua na lista/);
    assert.equal(db.tables.waitlist_openings[0].status, 'exhausted');
    assert.equal(fetch.sent.length, 2);
  } finally {
    fetch.restore();
  }
});

test('respeita a preferência de profissional e não oferece fora do horário de envio', async () => {
  const db = memoryDb({
    integration_settings: SETTINGS,
    waitlist_openings: [opening()],
    waitlist_entries: [entry({ id: 'e-1', professional_name: 'Cassiano' })],
    bookings: [],
  });
  const fetch = mockFetch();
  try {
    const night = Date.parse('2026-11-19T01:00:00Z'); // 22h do dia anterior em Fortaleza
    await processWaitlist(db, { now: night });
    assert.equal(db.tables.waitlist_openings[0].status, 'pending');
    const sixAm = Date.parse('2026-11-19T09:00:00Z'); // 6h em Fortaleza: ainda espera
    await processWaitlist(db, { now: sixAm });
    assert.equal(db.tables.waitlist_openings[0].status, 'pending');
    await processWaitlist(db, { now: NOW });
    assert.equal(fetch.sent.length, 0);
    assert.equal(db.tables.waitlist_openings[0].status, 'exhausted');
  } finally {
    fetch.restore();
  }
});

test('oferta vencida não agenda e só o próprio cliente responde', async () => {
  const db = memoryDb({
    waitlist_entries: [entry({ id: 'e-1', status: 'offered' })],
    waitlist_offers: [{ id: '00000000-0000-4000-8000-0000000000aa', opening_id: 'op-1', entry_id: 'e-1', date_key: DAY, time_slot: 600, professional_name: 'Vinicius', status: 'pending', expires_at: new Date(NOW - 60_000).toISOString() }],
  });
  assert.match(await respondOffer(db, { offerId: '00000000-0000-4000-8000-0000000000aa', phoneDigits: '99900000000', accept: true, now: NOW }), /não encontrada/);
  assert.match(await respondOffer(db, { offerId: '00000000-0000-4000-8000-0000000000aa', phoneDigits: '99981392210', accept: true, now: NOW }), /não está mais disponível/);
  assert.equal(db.tables.waitlist_offers[0].status, 'pending');
});

test('entrar e sair da lista de espera; contexto mostra a lista e a oferta pendente', async () => {
  const db = memoryDb({ waitlist_entries: [], waitlist_offers: [] });
  const closed = (() => { let k = TODAY; while (isOpenDay(k)) k = addDaysToKey(k, 1); return k; })();
  assert.match((await joinWaitlist(db, { phoneDigits: '99981392210', name: 'Fulano', dateKey: closed, services: [CORTE], now: NOW })).error, /não abre/);
  const first = await joinWaitlist(db, { phoneDigits: '99981392210', name: 'Fulano', dateKey: DAY, services: [CORTE], now: NOW });
  const again = await joinWaitlist(db, { phoneDigits: '99981392210', name: 'Fulano', dateKey: DAY, services: [CORTE], notes: 'de manhã', now: NOW });
  assert.equal(again.updated, true);
  assert.equal(db.tables.waitlist_entries.length, 1);
  assert.equal(db.tables.waitlist_entries[0].notes, 'de manhã');

  db.tables.waitlist_offers.push({ id: 'of-1', entry_id: first.id, date_key: DAY, time_slot: 600, professional_name: 'Vinicius', status: 'pending', expires_at: new Date(NOW + 600_000).toISOString() });
  const lines = await waitlistContext(db, '99981392210', NOW);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /OFERTA DE ENCAIXE PENDENTE id of-1/);

  assert.equal(await leaveWaitlist(db, { entryId: first.id, phoneDigits: '99900000000', now: NOW }), false);
  assert.equal(await leaveWaitlist(db, { entryId: first.id, phoneDigits: '99981392210', now: NOW }), true);
  assert.equal(db.tables.waitlist_entries[0].status, 'cancelled');
  assert.equal(db.tables.waitlist_offers[0].status, 'declined');
});

test('Vicky: regra do encaixe e ferramentas da lista de espera', () => {
  assert.match(SYSTEM_PROMPT, /Vou tentar! Após a confirmação dos clientes da agenda, se houver desistência, te aviso\./);
  assert.match(SYSTEM_PROMPT, /Só chame entrar_lista_espera depois que o cliente disser que sim/);
  const names = TOOLS.map((tool) => tool.name);
  for (const name of ['entrar_lista_espera', 'sair_lista_espera', 'responder_encaixe']) assert.ok(names.includes(name), name);
});

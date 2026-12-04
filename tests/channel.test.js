import test from 'node:test';
import assert from 'node:assert/strict';
import { getChannel } from '../api/_channel.js';

function fakeSupabase(settings) {
  return {
    from: () => ({
      select: () => ({
        eq: (_col, key) => ({ maybeSingle: async () => ({ data: settings[key] ? { value: settings[key] } : null }) }),
      }),
    }),
  };
}

const base = {
  whatsapp_web: { serviceUrl: 'https://x.up.railway.app', serviceSecret: 's' },
  whatsapp_ycloud: { apiKey: 'k'.repeat(20), phoneNumber: '+559984626896', wabaId: '1' },
};

test('Vicky pela YCloud e lembretes pelo WhatsApp Web', async () => {
  const supabase = fakeSupabase({ ...base, agent: { channel: 'official', remindersChannel: 'web' } });
  assert.equal((await getChannel(supabase)).type, 'official');
  assert.equal((await getChannel(supabase, null, { purpose: 'reminders' })).type, 'web');
});

test('sem canal próprio, lembretes seguem o canal da Vicky', async () => {
  const supabase = fakeSupabase({ ...base, agent: { channel: 'official' } });
  assert.equal((await getChannel(supabase, null, { purpose: 'reminders' })).type, 'official');
});

test('YCloud incompleta volta para o WhatsApp Web', async () => {
  const supabase = fakeSupabase({ ...base, whatsapp_ycloud: { apiKey: 'k'.repeat(20) }, agent: { channel: 'official' } });
  assert.equal((await getChannel(supabase)).type, 'web');
});

test('YCloud responde no número exato informado pelo WhatsApp', async () => {
  const { toE164 } = await import('../api/_ycloud.js');
  assert.equal(toE164('+559981392210'), '+559981392210');
  assert.equal(toE164('559981392210'), '+559981392210');
  assert.equal(toE164('99981392210'), '+5599981392210');
});

test('motivo de falha da Meta vira erro legível', async () => {
  const { deliveryErrorOf, sendYcloudText } = await import('../api/_ycloud.js');
  assert.equal(deliveryErrorOf({ status: 'sent' }), null);
  assert.equal(deliveryErrorOf({ status: 'failed', errorCode: '131049', errorMessage: 'Healthy ecosystem', whatsappApiError: { code: '131049', message: 'Healthy ecosystem' } }), '131049 · Healthy ecosystem');
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ id: 'm1', status: 'failed', errorCode: '131042', errorMessage: 'Business eligibility payment issue' }), { status: 200 });
  try {
    await assert.rejects(() => sendYcloudText({ apiKey: 'k', phoneNumber: '+559984626896' }, '+559981392210', 'oi'), /131042 · Business eligibility payment issue/);
  } finally {
    globalThis.fetch = original;
  }
});

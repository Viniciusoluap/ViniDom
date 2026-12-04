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

test('tudo sai pela API Oficial quando a YCloud está pronta', async () => {
  const supabase = fakeSupabase({ whatsapp_ycloud: { apiKey: 'k'.repeat(20), phoneNumber: '+559984626896', wabaId: '1' } });
  const channel = await getChannel(supabase);
  assert.equal(channel.type, 'official');
  assert.ok(channel.config);
});

test('sem YCloud pronta, nada é enviado (não há mais WhatsApp Web)', async () => {
  const channel = await getChannel(fakeSupabase({ whatsapp_ycloud: { apiKey: 'k'.repeat(20) } }));
  assert.equal(channel.config, null);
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

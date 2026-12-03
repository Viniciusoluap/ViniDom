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

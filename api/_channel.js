import { getYcloudConfig, isYcloudReady, sendYcloudTemplate, sendYcloudText } from './_ycloud.js';

// A Vicky, os lembretes e as respostas do painel saem só pela API Oficial do WhatsApp (YCloud).
export async function getChannel(supabase) {
  const config = await getYcloudConfig(supabase);
  return { type: 'official', config: isYcloudReady(config) ? config : null };
}

export const channelReady = (channel) => Boolean(channel?.config);

// items: [{ phoneDigits, waId?, message, name?, template?: { kind, values } }] → [{ ok, error }], na mesma ordem.
// `template` é usado para mensagens que o salão inicia; sem ele vai texto livre, que a Meta só entrega
// para quem escreveu nas últimas 24 horas.
export async function sendMessages(channel, items) {
  if (!channelReady(channel)) throw new Error('WhatsApp não configurado.');
  const results = [];
  for (const item of items) {
    try {
      const to = item.waId || item.phoneDigits;
      if (item.template) await sendYcloudTemplate(channel.config, to, item.template.kind, item.template.values);
      else await sendYcloudText(channel.config, to, item.message);
      results.push({ ok: true, error: null });
    } catch (error) {
      console.error('[ycloud] Falha ao enviar:', error.code || error.status || '', error.message);
      results.push({ ok: false, error: error.message });
    }
  }
  return results;
}

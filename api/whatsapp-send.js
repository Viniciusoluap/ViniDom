import { getAdminClient, parseBody, requireTeam, sendJson } from '../src/server/supabaseServer.js';
import { firstName, normalizePhoneDigits } from '../src/server/agentUtils.js';
import { logAgentMessage } from './_whatsapp.js';
import {
  createYcloudTemplate, getYcloudConfig, isYcloudReady, listAllYcloudTemplates, sendYcloudTemplateByName,
} from './_ycloud.js';

// Disparo em massa: só pela API Oficial (YCloud) e só com modelos aprovados pela Meta.
const MAX_RECIPIENTS = 50;

const fill = (text, values) => String(text || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => values[Number(n) - 1] ?? '');

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  const auth = await requireTeam(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor não configurado.' });

  const config = await getYcloudConfig(supabase);
  const ready = isYcloudReady(config);
  if (req.method === 'GET') {
    if (!ready) return sendJson(res, 200, { ready: false, templates: [] });
    try {
      return sendJson(res, 200, { ready: true, phoneNumber: config.phoneNumber, templates: await listAllYcloudTemplates(config) });
    } catch (error) {
      return sendJson(res, 502, { ready: true, templates: [], error: error.message || 'Não foi possível falar com a YCloud.' });
    }
  }

  if (!ready) return sendJson(res, 503, { error: 'Conecte a API Oficial (YCloud) para fazer disparos.' });
  const body = parseBody(req) || {};

  if (body.action === 'create') {
    try {
      const created = await createYcloudTemplate(config, {
        label: body.label, category: String(body.category || '').toUpperCase(), text: body.text,
      });
      return sendJson(res, 200, { created, templates: await listAllYcloudTemplates(config) });
    } catch (error) {
      return sendJson(res, error.status ? 502 : 400, { error: error.message });
    }
  }

  const recipients = Array.isArray(body.recipients) ? body.recipients : [];
  if (!recipients.length || recipients.length > MAX_RECIPIENTS) {
    return sendJson(res, 400, { error: `Envie entre 1 e ${MAX_RECIPIENTS} destinatários por vez.` });
  }
  let template;
  try {
    template = (await listAllYcloudTemplates(config)).find((t) => t.name === body.template && (!body.language || t.language === body.language));
  } catch (error) {
    return sendJson(res, 502, { error: error.message });
  }
  if (!template) return sendJson(res, 400, { error: 'Modelo não encontrado.' });
  if (template.status !== 'APPROVED') return sendJson(res, 400, { error: 'Esse modelo ainda não foi aprovado pela Meta.' });

  // {{1}} é sempre o primeiro nome do cliente; as outras variáveis vêm do formulário (iguais para todos).
  const extra = Array.isArray(body.params) ? body.params.map((v) => String(v ?? '').trim()) : [];
  if (template.variables > 1 && extra.slice(0, template.variables - 1).some((v) => !v)) {
    return sendJson(res, 400, { error: 'Preencha todas as variáveis do modelo.' });
  }

  const results = [];
  for (const recipient of recipients) {
    const digits = normalizePhoneDigits(recipient?.phone);
    const name = String(recipient?.name || '').slice(0, 120);
    if (!/^\d{10,11}$/.test(digits || '')) {
      results.push({ name, phone: String(recipient?.phone || ''), ok: false, error: 'WhatsApp inválido.' });
      continue;
    }
    const values = template.variables ? [firstName(name) || 'cliente', ...extra].slice(0, template.variables) : [];
    try {
      await sendYcloudTemplateByName(config, digits, template, values);
      await logAgentMessage(supabase, { phoneDigits: digits, role: 'assistant', source: 'bulk', content: fill(template.text, values) });
      results.push({ name, phone: String(recipient.phone), ok: true, error: null });
    } catch (error) {
      results.push({ name, phone: String(recipient.phone), ok: false, error: error.message || 'Falha no envio.' });
    }
  }
  return sendJson(res, 200, { results });
}

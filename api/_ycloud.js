import crypto from 'node:crypto';
import { readSetting } from './_whatsapp.js';

// API Oficial do WhatsApp pela YCloud (provedor autorizado pela Meta).
const API_BASE = 'https://api.ycloud.com/v2';
const LANGUAGE = 'pt_BR';
const SALON = 'Vinicius Cavalcante Visagismo';

// Mensagens que o salão inicia precisam de modelo aprovado pela Meta. O texto livre só vale
// para responder quem escreveu nas últimas 24 horas.
export const TEMPLATES = {
  confirmacao: {
    name: 'vc_confirmacao_vespera',
    category: 'UTILITY',
    text: 'Olá, {{1}}! Lembrete do seu horário amanhã ({{2}}) às {{3}}: {{4}}. Você confirma presença? Responda SIM ou NÃO.',
    example: ['Ana', '20/11', '14:00', 'Corte Feminino'],
  },
  lembrete_1h: {
    name: 'vc_lembrete_1h',
    category: 'UTILITY',
    text: 'Olá, {{1}}! Seu horário é hoje às {{2}}: {{3}}. Estamos te esperando.',
    example: ['Ana', '14:00', 'Corte Feminino'],
  },
  pos_atendimento: {
    name: 'vc_pos_atendimento',
    category: 'UTILITY',
    text: `Olá, {{1}}! Obrigado pela visita ao ${SALON}. Se tiver qualquer dúvida sobre o atendimento, é só responder esta mensagem.`,
    example: ['Ana'],
  },
  aniversario: {
    name: 'vc_aniversario',
    category: 'MARKETING',
    text: `Feliz aniversário, {{1}}! Um abraço de toda a equipe do ${SALON}.`,
    example: ['Ana'],
  },
  retorno: {
    name: 'vc_retorno',
    category: 'MARKETING',
    text: 'Olá, {{1}}! Já faz {{2}} dias da sua última visita. Quer agendar um novo horário? É só responder esta mensagem.',
    example: ['Ana', '30'],
  },
  aviso_equipe: {
    name: 'vc_aviso_equipe',
    category: 'UTILITY',
    text: 'Aviso da Vicky: {{1}} pediu atendimento pessoal. Resumo: {{2}}. Abra o painel para responder.',
    example: ['Ana (99) 99999-9999', 'quer falar sobre um pedido especial'],
  },
};

export async function getYcloudConfig(supabase) {
  const stored = (await readSetting(supabase, 'whatsapp_ycloud')) || {};
  const config = {
    apiKey: process.env.YCLOUD_API_KEY || stored.apiKey || '',
    webhookSecret: stored.webhookSecret || '',
    urlToken: stored.urlToken || '',
    phoneNumber: stored.phoneNumber || '',
    wabaId: stored.wabaId || '',
  };
  return config.apiKey ? config : null;
}

export const isYcloudReady = (config) => Boolean(config?.apiKey && config?.phoneNumber);

// Cabeçalho "YCloud-Signature: t=<segundos>,s=<hmac sha256 em hex>" sobre `${t}.${corpo bruto}`.
export function verifyYcloudSignature(rawBody, header, secret, now = Date.now()) {
  if (!Buffer.isBuffer(rawBody) || typeof header !== 'string' || !secret) return false;
  const fields = header.split(',').map((part) => part.trim().split('='));
  const timestamp = fields.find(([key]) => key === 't')?.[1];
  const signature = fields.find(([key]) => key === 's')?.[1];
  if (!/^\d+$/.test(timestamp || '') || !/^[a-fA-F0-9]{64}$/.test(signature || '')) return false;
  if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

// Aceita o número exato do WhatsApp ("+55...", como a Meta informa) ou DDD + número.
export const toE164 = (value) => {
  const raw = String(value || '').trim();
  if (raw.startsWith('+')) return `+${raw.replace(/\D/g, '')}`;
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 12 && digits.startsWith('55') ? `+${digits}` : `+55${digits}`;
};

async function ycloudFetch(config, path, { method = 'GET', body } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { 'X-API-Key': config.apiKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || `A YCloud respondeu ${response.status}.`;
    throw Object.assign(new Error(message), { status: response.status, code: data?.error?.code });
  }
  return data;
}

// Motivo de falha que a YCloud/Meta devolve numa mensagem (ex.: "131049 · ...").
export function deliveryErrorOf(msg) {
  if (!msg || msg.status !== 'failed') return null;
  const api = msg.whatsappApiError || {};
  const details = api.error_data?.details || '';
  const parts = [msg.errorCode || api.code, msg.errorMessage || api.message, details && details !== msg.errorMessage ? details : '']
    .filter(Boolean).map((v) => String(v).trim());
  return [...new Set(parts)].join(' · ') || 'falha na entrega';
}

// O envio direto já devolve o status: se a Meta recusou na hora, vira erro com o motivo.
async function sendDirect(config, body) {
  const data = await ycloudFetch(config, '/whatsapp/messages/sendDirectly', { method: 'POST', body });
  const reason = deliveryErrorOf(data);
  if (reason) throw Object.assign(new Error(`A Meta não entregou: ${reason}`), { code: data.errorCode, delivery: data });
  return data;
}

// Consulta o status atual de uma mensagem já enviada (id da YCloud).
export function getYcloudMessage(config, id) {
  return ycloudFetch(config, `/whatsapp/messages/${encodeURIComponent(id)}`);
}

export function sendYcloudText(config, phoneDigits, text) {
  return sendDirect(config, { from: config.phoneNumber, to: toE164(phoneDigits), type: 'text', text: { body: String(text).slice(0, 4000) } });
}

// A Meta recusa parâmetro vazio, com quebra de linha ou com muitos espaços seguidos.
export function templateParams(values) {
  return values.map((value) => {
    const clean = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return { type: 'text', text: clean || '-' };
  });
}

export function sendYcloudTemplate(config, phoneDigits, kind, values) {
  const template = TEMPLATES[kind];
  if (!template) throw new Error(`Modelo desconhecido: ${kind}`);
  return sendDirect(config, {
    from: config.phoneNumber,
    to: toE164(phoneDigits),
    type: 'template',
    template: {
      name: template.name,
      language: { code: LANGUAGE, policy: 'deterministic' },
      components: [{ type: 'body', parameters: templateParams(values) }],
    },
  });
}

export async function listYcloudPhones(config) {
  const data = await ycloudFetch(config, '/whatsapp/phoneNumbers?limit=100');
  return (data.items || []).map((item) => ({
    phoneNumber: item.phoneNumber,
    wabaId: item.wabaId,
    status: item.status || null,
    qualityRating: item.qualityRating || null,
    verifiedName: item.verifiedName || null,
  }));
}

export async function listYcloudTemplates(config) {
  if (!config.wabaId) return [];
  const data = await ycloudFetch(config, `/whatsapp/templates?limit=100&filter.wabaId=${encodeURIComponent(config.wabaId)}`);
  const byName = new Map((data.items || []).filter((item) => item.language === LANGUAGE).map((item) => [item.name, item]));
  return Object.entries(TEMPLATES).map(([kind, template]) => {
    const found = byName.get(template.name);
    return {
      kind,
      name: template.name,
      text: template.text,
      requestedCategory: template.category,
      category: found?.category || null,
      status: found?.status || 'NAO_CRIADO',
      reason: found?.reason || null,
    };
  });
}

// Cria na YCloud os modelos que ainda não existem. A aprovação é da Meta e pode levar de minutos a um dia.
export async function ensureYcloudTemplates(config) {
  if (!config.wabaId) throw new Error('Conecte o número na YCloud antes de criar os modelos.');
  const current = await listYcloudTemplates(config);
  const results = [];
  for (const item of current) {
    if (item.status !== 'NAO_CRIADO') { results.push({ name: item.name, created: false, status: item.status }); continue; }
    const template = TEMPLATES[item.kind];
    try {
      const created = await ycloudFetch(config, '/whatsapp/templates', {
        method: 'POST',
        body: {
          wabaId: config.wabaId,
          name: template.name,
          language: LANGUAGE,
          category: template.category,
          components: [{ type: 'BODY', text: template.text, example: { body_text: [template.example] } }],
        },
      });
      results.push({ name: template.name, created: true, status: created.status || 'PENDING' });
    } catch (error) {
      results.push({ name: template.name, created: false, status: 'ERRO', error: error.message });
    }
  }
  return results;
}

// Todos os modelos da conta (os automáticos da Vicky e os criados no painel para disparo em massa).
const SYSTEM_NAMES = new Set(Object.values(TEMPLATES).map((t) => t.name));

export const countVariables = (text) => {
  const found = String(text || '').match(/\{\{\s*(\d+)\s*\}\}/g) || [];
  return found.reduce((max, item) => Math.max(max, Number(item.replace(/\D/g, ''))), 0);
};

export async function listAllYcloudTemplates(config) {
  if (!config.wabaId) return [];
  const data = await ycloudFetch(config, `/whatsapp/templates?limit=100&filter.wabaId=${encodeURIComponent(config.wabaId)}`);
  return (data.items || []).map((item) => {
    const body = (item.components || []).find((c) => String(c.type).toUpperCase() === 'BODY');
    const text = body?.text || '';
    return {
      name: item.name,
      language: item.language,
      category: item.category || null,
      status: item.status || 'PENDING',
      reason: item.reason || null,
      text,
      variables: countVariables(text),
      system: SYSTEM_NAMES.has(item.name),
    };
  });
}

// Nome do modelo: minúsculas, números e "_" (regra da Meta).
export function templateSlug(label) {
  const base = String(label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return base ? `vc_${base}` : '';
}

// Texto do painel usa {nome}; a Meta usa {{1}}. O exemplo é obrigatório para aprovação.
export function toMetaText(text) {
  return String(text || '').replace(/\{nome\}/gi, '{{1}}').trim();
}

export async function createYcloudTemplate(config, { label, category, text }) {
  if (!config.wabaId) throw new Error('Conecte o número na YCloud antes de criar modelos.');
  const name = templateSlug(label);
  if (!name) throw new Error('Dê um nome ao modelo.');
  if (!['MARKETING', 'UTILITY'].includes(category)) throw new Error('Categoria inválida.');
  const body = toMetaText(text);
  if (body.length < 10 || body.length > 1000) throw new Error('A mensagem precisa ter entre 10 e 1000 caracteres.');
  const vars = countVariables(body);
  if (vars > 1) throw new Error('Use só {nome} como variável.');
  if (/^\{\{1\}\}|\{\{1\}\}$/.test(body)) throw new Error('A Meta não aceita a mensagem começando ou terminando com {nome}. Coloque uma palavra antes/depois.');
  const component = { type: 'BODY', text: body };
  if (vars) component.example = { body_text: [['Ana']] };
  const created = await ycloudFetch(config, '/whatsapp/templates', {
    method: 'POST',
    body: { wabaId: config.wabaId, name, language: LANGUAGE, category, components: [component] },
  });
  return { name, status: created.status || 'PENDING' };
}

export function sendYcloudTemplateByName(config, phoneDigits, { name, language }, values) {
  return sendDirect(config, {
    from: config.phoneNumber,
    to: toE164(phoneDigits),
    type: 'template',
    template: {
      name,
      language: { code: language || LANGUAGE, policy: 'deterministic' },
      ...(values.length ? { components: [{ type: 'body', parameters: templateParams(values) }] } : {}),
    },
  });
}

// Baixa o arquivo recebido (o link da YCloud já vem assinado) e devolve em base64 para o armazenamento.
export async function downloadYcloudMedia(config, link, maxBytes) {
  if (!link || !/^https:\/\/api\.ycloud\.com\//.test(link)) return null;
  try {
    const response = await fetch(link, { headers: { 'X-API-Key': config.apiKey }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return null;
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > maxBytes) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length && buffer.length <= maxBytes ? buffer.toString('base64') : null;
  } catch (error) {
    console.error('[ycloud] Falha ao baixar mídia:', error.message);
    return null;
  }
}

import { getAdminClient, sendJson } from '../src/server/supabaseServer.js';

// B7: o site só precisa do primeiro nome para preencher o formulário — nunca o nome completo.
// Limite de tentativas por IP (por instância do servidor) para dificultar varredura de números.
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map();

export function allowLookup(ip, now = Date.now()) {
  const entry = hits.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    if (hits.size > 5000) hits.clear();
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

export const firstNameOnly = (name) => String(name || '').trim().split(/\s+/)[0] || null;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }
  res.setHeader('Cache-Control', 'private, no-store');
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  if (!allowLookup(ip)) return sendJson(res, 429, { error: 'Muitas consultas. Tente mais tarde.' });
  const phone = String(req.query?.phone || '').replace(/\D/g, '');
  if (!/^[0-9]{10,11}$/.test(phone)) return sendJson(res, 400, { error: 'WhatsApp inválido.' });
  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Cadastro indisponível.' });
  const { data, error } = await supabase.from('clients').select('name').eq('phone_digits', phone).maybeSingle();
  if (error) return sendJson(res, 503, { error: 'Cadastro indisponível.' });
  return sendJson(res, 200, { name: firstNameOnly(data?.name) });
}

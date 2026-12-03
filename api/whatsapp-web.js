import { getAdminClient, requireTeam, sendJson, parseBody } from '../src/server/supabaseServer.js';


async function getWebConfig(supabase) {
  const { data } = await supabase.from('integration_settings').select('value').eq('key', 'whatsapp_web').maybeSingle();
  return data?.value || null;
}

async function callService(config, path, options = {}) {
  const response = await fetch(`${config.serviceUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${config.serviceSecret}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    if (response.status >= 500) return { ok: false, status: response.status };
    return { ok: false, status: response.status, error: 'wrong_service' };
  }
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

function serviceError(result) {
  if (!result) return 'Serviço do WhatsApp Web indisponível (sem resposta do Railway).';
  if (result.error === 'wrong_service') return 'Esta URL abre o site, não o serviço de WhatsApp Web. Configure o Railway para executar whatsapp-service.';
  if (result.status === 401) return 'O segredo do serviço não confere com o SERVICE_SECRET do Railway.';
  if (result.status === 502 || result.status === 503) return `O Railway não conseguiu falar com o serviço (código ${result.status}). Ele pode estar reiniciando: aguarde 1 minuto e atualize.`;
  if (result.status === 404) return 'O Railway não encontrou o serviço nesse endereço (código 404). Confira o domínio em Settings > Networking.';
  console.error('[whatsapp-web] Resposta inesperada do serviço:', result.status, JSON.stringify(result.data || {}).slice(0, 300));
  return `Não foi possível consultar o serviço do WhatsApp Web (código ${result.status}).`;
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Método não permitido.' });
  }

  const auth = await requireTeam(req);
  if (auth.error) return sendJson(res, auth.status, { error: auth.error });

  const supabase = getAdminClient();
  if (!supabase) return sendJson(res, 503, { error: 'Servidor não configurado.' });

  const config = await getWebConfig(supabase);
  const configured = Boolean(config?.serviceUrl && config?.serviceSecret);

  if (req.method === 'GET') {
    const action = String(req.query?.action || 'status');
    if (!configured) return sendJson(res, 200, { configured: false, status: 'not_configured' });

    if (action === 'qr') {
      const result = await callService(config, '/qr').catch(() => null);
      if (!result || !result.ok) return sendJson(res, 502, { configured: true, error: serviceError(result) });
      return sendJson(res, 200, { configured: true, qr: result.data.qrDataUrl || null });
    }

    const result = await callService(config, '/status').catch(() => null);
    if (!result || !result.ok) return sendJson(res, 200, { configured: true, status: 'unreachable', error: serviceError(result) });
    if (!['connecting', 'qr_pending', 'connected', 'disconnected'].includes(result.data.status)) {
      return sendJson(res, 200, { configured: true, status: 'unreachable', error: 'O serviço respondeu sem um estado de conexão válido.' });
    }
    return sendJson(res, 200, { configured: true, status: result.data.status || 'unknown', phone: result.data.phone || null, stats: result.data.stats || null });
  }

  if (!configured) return sendJson(res, 503, { error: 'WhatsApp Web não configurado no servidor.' });

  const body = parseBody(req);
  const action = String(body?.action || '');

  if (action === 'disconnect') {
    const result = await callService(config, '/disconnect', { method: 'POST' }).catch(() => null);
    return sendJson(res, result?.ok ? 200 : 502, { ok: Boolean(result?.ok), ...(!result?.ok ? { error: serviceError(result) } : {}) });
  }

  if (action === 'send') {
    return sendJson(res, 410, { error: 'O disparo em massa agora sai só pela API Oficial (YCloud), com modelos aprovados.' });
  }

  return sendJson(res, 400, { error: 'Ação inválida.' });
}

import { useState } from 'react';
import { Check, Copy, RefreshCw, Save, ShieldCheck } from 'lucide-react';

// Configuração da API Oficial do WhatsApp pela YCloud, em passos.
export default function YcloudPanel({ ycloud, agentChannel, authFetch, onChanged }) {
  const [apiKey, setApiKey] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [phones, setPhones] = useState(null);
  const [copied, setCopied] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testResult, setTestResult] = useState(null);

  const STATUS_LABEL = { accepted: 'aceita, aguardando a Meta', sent: 'enviada', delivered: 'entregue', read: 'lida', failed: 'não entregue' };

  const runTest = async () => {
    setBusy('test');
    setTestResult(null);
    try {
      const { ok, data } = await authFetch('/api/whatsapp-config', { method: 'POST', body: JSON.stringify({ channel: 'ycloud', action: 'test', phone: testPhone.trim() }) });
      setTestResult(ok ? data : { status: 'failed', reason: data.error || 'Não foi possível testar.' });
    } catch (err) {
      setTestResult({ status: 'failed', reason: err.message });
    } finally {
      setBusy('');
    }
  };

  const call = async (label, body, successMsg) => {
    setBusy(label);
    setMessage('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-config', { method: 'POST', body: JSON.stringify(body) });
      if (!ok) throw new Error(data.error || 'Não foi possível concluir.');
      if (data.phones) setPhones(data.phones);
      if (successMsg) setMessage(typeof successMsg === 'function' ? successMsg(data) : successMsg);
      await onChanged();
      return data;
    } catch (err) {
      setMessage(err.message);
      return null;
    } finally {
      setBusy('');
    }
  };

  const saveKey = async () => {
    const data = await call('key', { channel: 'ycloud', action: 'save', apiKey: apiKey.trim() },
      (d) => (d.phoneNumber ? `Chave salva. Número conectado: ${d.phoneNumber}.` : 'Chave salva. Nenhum número conectado na YCloud ainda.'));
    if (data) setApiKey('');
  };

  const saveSecret = async () => {
    const data = await call('secret', { channel: 'ycloud', action: 'save', webhookSecret: webhookSecret.trim() }, 'Segredo do webhook salvo.');
    if (data) setWebhookSecret('');
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(ycloud.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage('Não foi possível copiar. Selecione o endereço e copie manualmente.');
    }
  };

  const official = agentChannel === 'official';

  return (
    <section className="mb-8">
      <div className="flex items-center gap-3 mb-4">
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest flex items-center gap-1.5">
          <ShieldCheck size={13} /> API Oficial pela YCloud (disparo em massa)
        </h2>
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 ${ycloud.ready ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
          {!ycloud.configured ? 'Não configurado' : ycloud.ready ? `Número ${ycloud.phoneNumber}` : 'Falta conectar o número'}
        </span>
        {official
          ? <span className="text-[10px] font-bold px-2 py-0.5 bg-brand-900 text-white">Vicky atendendo por aqui</span>
          : <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 text-amber-700">Em espera · só disparo em massa</span>}
      </div>

      <div className="bg-white border border-brand-100 p-5 space-y-6">
        <div>
          <p className="text-sm font-semibold text-brand-900 mb-1">1. Chave da API</p>
          <p className="text-xs text-brand-400 mb-2">
            Na YCloud: Developers → API Keys. Cole a chave aqui; ela fica guardada no servidor.
            {ycloud.configured && <> Chave atual: <code className="bg-warm-50 px-1">{ycloud.apiKeyPreview}</code></>}
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={ycloud.configured ? 'Colar uma chave nova para trocar' : 'Chave da API da YCloud'}
              autoComplete="off"
              className="input-field text-sm flex-1 min-w-[220px]"
            />
            <button type="button" onClick={saveKey} disabled={busy !== '' || !apiKey.trim()} className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 disabled:opacity-40">
              <Save size={13} /> {busy === 'key' ? 'Conferindo...' : 'Salvar chave'}
            </button>
          </div>
        </div>

        {ycloud.configured && (
          <div>
            <p className="text-sm font-semibold text-brand-900 mb-1">2. Endereço para receber as mensagens (webhook)</p>
            <p className="text-xs text-brand-400 mb-2">
              Na YCloud: Developers → Webhook → Add Endpoints. Cole o endereço abaixo e marque os eventos{' '}
              <code className="bg-warm-50 px-1">whatsapp.inbound_message.received</code> e{' '}
              <code className="bg-warm-50 px-1">whatsapp.smb.message.echoes</code>. Não compartilhe este endereço.
            </p>
            <div className="flex flex-wrap gap-2 mb-3">
              <input type="text" readOnly value={ycloud.webhookUrl} onFocus={(e) => e.target.select()} className="input-field text-xs flex-1 min-w-[220px] font-mono" />
              <button type="button" onClick={copyUrl} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1.5">
                {copied ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}
              </button>
            </div>
            <p className="text-xs text-brand-400 mb-2">
              Depois de salvar o endpoint, a YCloud mostra um segredo (signing secret). Cole aqui.
              {ycloud.hasWebhookSecret && <strong className="text-green-700"> Segredo já salvo.</strong>}
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder="Segredo do webhook"
                autoComplete="off"
                className="input-field text-sm flex-1 min-w-[220px]"
              />
              <button type="button" onClick={saveSecret} disabled={busy !== '' || !webhookSecret.trim()} className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 disabled:opacity-40">
                <Save size={13} /> {busy === 'secret' ? 'Salvando...' : 'Salvar segredo'}
              </button>
            </div>
          </div>
        )}

        {ycloud.configured && (
          <div>
            <p className="text-sm font-semibold text-brand-900 mb-1">3. Número conectado</p>
            <p className="text-xs text-brand-400 mb-2">
              Em espera: as conexões ficam guardadas e esta conexão é usada só para o disparo em massa, com modelos aprovados pela Meta (aba Templates). A Vicky atende pelo WhatsApp Web; mensagens que chegam pela YCloud são ignoradas para não duplicar conversas.
            </p>
            <div className="flex flex-wrap gap-2 mb-3">
              <button type="button" onClick={() => call('status', { channel: 'ycloud', action: 'status' })} disabled={busy !== ''} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1.5 disabled:opacity-40">
                <RefreshCw size={13} className={busy === 'status' ? 'animate-spin' : ''} /> Verificar conexão
              </button>
            </div>
            <div className="border border-brand-100 bg-warm-50 p-3 mb-3 space-y-2">
              <p className="text-xs font-semibold text-brand-900">Testar entrega</p>
              <p className="text-[11px] text-brand-400">Use um WhatsApp que escreveu para o salão nas últimas 24 horas. O teste mostra se a Meta entregou e, se não, o motivo.</p>
              <div className="flex flex-wrap gap-2">
                <input type="tel" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="(99) 98139-2210" className="input-field text-sm flex-1 min-w-[180px]" />
                <button type="button" onClick={runTest} disabled={busy !== '' || testPhone.replace(/\D/g, '').length < 10} className="btn-primary text-xs py-2 px-4 disabled:opacity-40">
                  {busy === 'test' ? 'Testando...' : 'Testar entrega'}
                </button>
              </div>
              {testResult && (
                <div className={`text-xs p-2 border ${testResult.status === 'failed' ? 'border-red-200 bg-red-50 text-red-700' : ['delivered', 'read'].includes(testResult.status) ? 'border-green-200 bg-green-50 text-green-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                  <p><strong>Resultado:</strong> {STATUS_LABEL[testResult.status] || testResult.status}{testResult.to ? ` (para ${testResult.to})` : ''}</p>
                  {testResult.reason && <p><strong>Motivo:</strong> {testResult.reason}</p>}
                  {testResult.phone && <p>Número do salão na YCloud: {testResult.phone.phoneNumber} · status {testResult.phone.status || '—'}{testResult.phone.qualityRating ? ` · qualidade ${testResult.phone.qualityRating}` : ''}{testResult.phone.verifiedName ? ` · nome ${testResult.phone.verifiedName}` : ''}</p>}
                </div>
              )}
            </div>

            {phones && (
              <p className="text-xs text-brand-500 mb-2">
                {phones.length
                  ? phones.map((p) => `${p.phoneNumber} (${p.status || 'sem status'}${p.qualityRating ? `, qualidade ${p.qualityRating}` : ''})`).join(' · ')
                  : 'Nenhum número conectado na YCloud ainda.'}
              </p>
            )}
          </div>
        )}

        {message && <p className="text-xs text-brand-500">{message}</p>}
      </div>
    </section>
  );
}

import { useState } from 'react';
import { FileText, Plus, RefreshCw, Send } from 'lucide-react';
import { SYSTEM_LABEL, TEMPLATE_STATUS, templateTitle } from '../utils/templates';

// Modelos de mensagem da API Oficial: criar, mandar para aprovação da Meta e acompanhar o status.
export default function TemplatesPanel({ ycloudReady, templates, loading, error, authFetch, onReload, onGoToApi }) {
  const [form, setForm] = useState({ label: '', category: 'MARKETING', text: 'Olá, {nome}! ' });
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  const create = async () => {
    setBusy('create'); setMessage('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-send', { method: 'POST', body: JSON.stringify({ action: 'create', ...form }) });
      if (!ok) throw new Error(data.error || 'Não foi possível criar o modelo.');
      setMessage('Modelo enviado para a Meta. A aprovação costuma levar de minutos a um dia.');
      setForm({ label: '', category: 'MARKETING', text: 'Olá, {nome}! ' });
      await onReload();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy('');
    }
  };

  const createSystem = async () => {
    setBusy('system'); setMessage('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-config', { method: 'POST', body: JSON.stringify({ channel: 'ycloud', action: 'templates' }) });
      if (!ok) throw new Error(data.error || 'Não foi possível criar.');
      setMessage('Modelos automáticos da Vicky enviados para análise da Meta.');
      await onReload();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy('');
    }
  };

  if (!ycloudReady) {
    return (
      <div className="bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-700">
        Os modelos ficam na API Oficial (YCloud). Conecte o número primeiro.{' '}
        <button type="button" onClick={onGoToApi} className="underline font-semibold">Ir para API Oficial</button>
      </div>
    );
  }

  const missingSystem = Object.keys(SYSTEM_LABEL).some((name) => !templates.some((t) => t.name === name));
  const ordered = [...templates].sort((a, b) => Number(a.system) - Number(b.system) || a.name.localeCompare(b.name));

  return (
    <section className="space-y-6">
      <div>
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest flex items-center gap-1.5"><FileText size={13} /> Modelos de mensagem</h2>
          <button type="button" onClick={onReload} disabled={loading} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 disabled:opacity-40">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar status
          </button>
        </div>
        <p className="text-xs text-brand-400 mb-3">
          Disparo em massa só sai pela API Oficial e só com modelo aprovado pela Meta. No envio, só o nome do cliente muda.
        </p>
        {error && <p className="text-xs text-red-600 mb-2">{error}</p>}
        {!loading && !templates.length && <p className="text-sm text-brand-300 bg-white border border-brand-100 p-6 text-center">Nenhum modelo criado ainda.</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ordered.map((t) => {
            const st = TEMPLATE_STATUS[t.status] || { label: t.status, cls: 'bg-warm-50 text-brand-500' };
            return (
              <div key={`${t.name}-${t.language}`} className="bg-white border border-brand-100 p-4 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-brand-900 text-sm capitalize">{templateTitle(t)}</p>
                  <span className={`text-[10px] font-bold px-2 py-0.5 shrink-0 ${st.cls}`}>{st.label}</span>
                </div>
                <p className="text-xs text-brand-500 leading-relaxed whitespace-pre-wrap">{t.text}</p>
                <p className="text-[10px] text-brand-300 mt-auto">
                  {t.category === 'MARKETING' ? 'Marketing' : t.category === 'UTILITY' ? 'Utilidade' : t.category || ''}
                  {t.system ? ' · usado automaticamente pela Vicky' : ''}
                  {t.status === 'REJECTED' && t.reason ? ` · motivo: ${t.reason}` : ''}
                </p>
              </div>
            );
          })}
        </div>
        {missingSystem && (
          <button type="button" onClick={createSystem} disabled={busy !== ''} className="btn-secondary text-xs py-2 px-4 mt-3 disabled:opacity-40">
            {busy === 'system' ? 'Enviando...' : 'Enviar os modelos automáticos da Vicky para a Meta'}
          </button>
        )}
      </div>

      <div className="bg-white border border-brand-100 p-5 space-y-3">
        <p className="text-sm font-semibold text-brand-900 flex items-center gap-1.5"><Plus size={14} /> Novo modelo</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Nome</p>
            <input className="input-field text-sm" value={form.label} maxLength={40} placeholder="Ex.: Promoção de dezembro"
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
          </div>
          <div>
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Tipo</p>
            <select className="input-field text-sm" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              <option value="MARKETING">Marketing (promoção, convite, novidade)</option>
              <option value="UTILITY">Utilidade (aviso sobre atendimento)</option>
            </select>
          </div>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Mensagem</p>
          <textarea className="input-field text-sm resize-none" rows={5} value={form.text} maxLength={1000}
            onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))} />
          <p className="text-[10px] text-brand-300 mt-1">
            Use <code className="bg-warm-50 px-1">{'{nome}'}</code> para o primeiro nome do cliente (não comece nem termine a mensagem com ele). Depois de aprovado, o texto não muda.
          </p>
        </div>
        <button type="button" onClick={create} disabled={busy !== '' || !form.label.trim() || form.text.trim().length < 10}
          className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 disabled:opacity-40">
          <Send size={13} /> {busy === 'create' ? 'Enviando...' : 'Enviar para aprovação da Meta'}
        </button>
        {message && <p className="text-xs text-brand-500">{message}</p>}
      </div>
    </section>
  );
}

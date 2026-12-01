import { useMemo, useState } from 'react';
import { Search, Send } from 'lucide-react';
import { templateTitle } from '../utils/templates';

const digitsOf = (phone) => String(phone || '').replace(/\D/g, '');
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'cliente';

// Disparo em massa pela API Oficial (YCloud), só com modelos aprovados.
export default function BulkSend({ clients, templates, ycloudReady, authFetch, onResult, onGoToTemplates, onGoToApi }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [templateKey, setTemplateKey] = useState('');
  const [params, setParams] = useState([]);
  const [sending, setSending] = useState(false);

  const approved = templates.filter((t) => t.status === 'APPROVED');
  const template = approved.find((t) => `${t.name}|${t.language}` === templateKey) || null;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    if (!term) return clients;
    return clients.filter((c) => c.name.toLowerCase().includes(term) || (digits && digitsOf(c.phone).includes(digits)));
  }, [clients, search]);

  const filteredDigits = filtered.map((c) => digitsOf(c.phone));
  const checkedInView = filteredDigits.filter((d) => selected.has(d)).length;
  const allInView = filteredDigits.length > 0 && checkedInView === filteredDigits.length;

  const toggle = (d) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(d)) next.delete(d); else next.add(d);
    return next;
  });
  // Marca/desmarca só quem aparece na busca, sem mexer nos demais já escolhidos.
  const toggleAll = () => setSelected((prev) => {
    const next = new Set(prev);
    filteredDigits.forEach((d) => (allInView ? next.delete(d) : next.add(d)));
    return next;
  });

  const extraCount = template ? Math.max(0, template.variables - 1) : 0;
  const sample = clients.find((c) => selected.has(digitsOf(c.phone)));
  const preview = template ? String(template.text).replace(/\{\{(\d+)\}\}/g, (_, n) => (
    Number(n) === 1 ? firstName(sample?.name || 'Ana') : (params[Number(n) - 2] || `[variável ${n}]`))) : '';
  const missingParams = extraCount > 0 && Array.from({ length: extraCount }, (_, i) => params[i]).some((v) => !String(v || '').trim());

  const send = async () => {
    if (!template || !selected.size || sending || missingParams) return;
    const recipients = clients.filter((c) => selected.has(digitsOf(c.phone))).map((c) => ({ name: c.name, phone: c.phone }));
    if (!window.confirm(`Enviar "${templateTitle(template)}" para ${recipients.length} cliente(s)?`)) return;
    setSending(true);
    const all = [];
    try {
      for (let i = 0; i < recipients.length; i += 50) {
        const { ok, data } = await authFetch('/api/whatsapp-send', {
          method: 'POST',
          body: JSON.stringify({ template: template.name, language: template.language, params: params.slice(0, extraCount), recipients: recipients.slice(i, i + 50) }),
        });
        if (!ok) throw new Error(data.error || 'Falha no envio.');
        all.push(...(data.results || []));
      }
      onResult(all);
    } catch (err) {
      onResult([...all, { name: 'Sistema', phone: '', ok: false, error: err.message }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <section>
      <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-2">Disparo em Massa</h2>
      <p className="text-xs text-brand-400 mb-4">Sai pela API Oficial (YCloud), sem risco de bloqueio do número. A Vicky continua atendendo pelo WhatsApp Web.</p>

      {!ycloudReady && (
        <div className="bg-amber-50 border border-amber-200 px-4 py-3 mb-4 text-xs text-amber-700">
          ⚠️ Conecte a API Oficial (YCloud) para liberar o disparo.{' '}
          <button type="button" onClick={onGoToApi} className="underline font-semibold">Ir para API Oficial</button>
        </div>
      )}
      {ycloudReady && !approved.length && (
        <div className="bg-amber-50 border border-amber-200 px-4 py-3 mb-4 text-xs text-amber-700">
          ⚠️ Nenhum modelo aprovado pela Meta ainda. Crie um modelo e aguarde a aprovação para disparar.{' '}
          <button type="button" onClick={onGoToTemplates} className="underline font-semibold">Ir para Templates</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-brand-100 flex flex-col min-h-0">
          <div className="px-4 pt-4 pb-3 border-b border-brand-50 space-y-2">
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest">Destinatários</p>
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-300 pointer-events-none" />
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar cliente..." className="input-field pl-8 text-sm py-2" />
            </div>
            <label className="flex items-center gap-2 text-xs text-brand-500 cursor-pointer select-none">
              <input type="checkbox" checked={allInView} onChange={toggleAll} disabled={!filtered.length} className="w-4 h-4 accent-brand-900" />
              <span className="font-semibold">Selecionar todos{search.trim() ? ' da busca' : ''}</span>
              <span className="ml-auto text-brand-400">{selected.size} de {clients.length} selecionados</span>
            </label>
          </div>
          <div className="overflow-y-auto max-h-72">
            {!filtered.length ? (
              <p className="text-center text-brand-300 text-sm py-8">Nenhum cliente encontrado.</p>
            ) : filtered.map((c) => {
              const d = digitsOf(c.phone);
              const checked = selected.has(d);
              return (
                <label key={d} className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-warm-50 border-b border-brand-50 last:border-0 ${checked ? 'bg-warm-50' : ''}`}>
                  <input type="checkbox" checked={checked} onChange={() => toggle(d)} className="w-4 h-4 accent-brand-900" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-brand-900 truncate">{c.name || '—'}</p>
                    <p className="text-xs text-brand-400 truncate">{c.phone}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-brand-100 p-4 flex flex-col gap-4">
          <div>
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Modelo aprovado</p>
            <select value={templateKey} onChange={(e) => { setTemplateKey(e.target.value); setParams([]); }} disabled={!approved.length} className="input-field text-sm disabled:opacity-50">
              <option value="">— Selecione um modelo —</option>
              {approved.map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{templateTitle(t)}</option>)}
            </select>
          </div>
          {Array.from({ length: extraCount }, (_, i) => (
            <div key={i}>
              <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Variável {i + 2} (igual para todos)</p>
              <input className="input-field text-sm" value={params[i] || ''} maxLength={200}
                onChange={(e) => setParams((p) => { const next = [...p]; next[i] = e.target.value; return next; })} />
            </div>
          ))}
          <div className="flex-1">
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Prévia</p>
            <div className="bg-warm-50 border border-brand-50 p-3 text-sm text-brand-900 whitespace-pre-wrap min-h-[120px]">
              {template ? preview : <span className="text-brand-300">Escolha um modelo para ver a mensagem. Só o nome do cliente muda.</span>}
            </div>
            {template && <p className="text-[10px] text-brand-300 mt-1">Exemplo com {sample ? 'o primeiro cliente selecionado' : 'um nome qualquer'}. O texto é o aprovado pela Meta.</p>}
          </div>
          <button type="button" onClick={send} disabled={!ycloudReady || !template || !selected.size || sending || missingParams}
            className="btn-primary text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
            <Send size={14} /> {sending ? 'Enviando...' : `Enviar para ${selected.size} contato${selected.size !== 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </section>
  );
}


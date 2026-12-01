import { useEffect, useState } from 'react';
import { CalendarCheck, Check, Copy, Download, Link2, RefreshCw } from 'lucide-react';
import { apiFetch } from '../utils/apiFetch';

// Aba AVEC: leva os agendamentos do sistema para outra agenda usando o Google Agenda como ponte
// (ou o link .ics, que qualquer app de agenda consegue assinar).
export default function AvecPanel() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const call = async (body, label) => {
    setBusy(label || 'load');
    setMessage('');
    try {
      const { ok, data } = await apiFetch('/api/calendar-status', body ? { method: 'POST', body: JSON.stringify(body) } : {});
      if (!ok) throw new Error(data.error || 'Não foi possível concluir.');
      setStatus(data);
      if (data.summary) {
        const s = data.summary;
        setMessage(s.attempted
          ? `Enviados ao Google: ${s.synced}. Cancelados removidos: ${s.cancelled}.${s.failed ? ` Falhas: ${s.failed}${s.errors?.[0] ? ` (${s.errors[0]})` : ''}.` : ''}`
          : 'Tudo em dia: nada pendente para enviar.');
      }
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy('');
    }
  };

  useEffect(() => { void call(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(status.feedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage('Não foi possível copiar. Toque no link e copie manualmente.');
    }
  };

  const up = status?.upcoming || {};
  const pending = (up.pending || 0) + (up.failed || 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <section className="bg-white border border-brand-100 p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarCheck size={16} className="text-brand-900" />
          <h2 className="text-sm font-semibold text-brand-900">1. Google Agenda (a ponte)</h2>
          {status && (
            <span className={`text-[10px] font-bold px-2 py-0.5 ${status.configured ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
              {status.configured ? 'Conectado' : 'Não configurado'}
            </span>
          )}
        </div>
        <p className="text-xs text-brand-400 leading-relaxed">
          Todo agendamento do sistema (site, Vicky, painel, almoços e horários fixos) vai sozinho para a agenda do salão no Google, com o nome do profissional.
          A sincronização roda a cada agendamento e uma vez por dia; use o botão para enviar agora o que estiver pendente.
        </p>
        {status && (
          <p className="text-xs text-brand-600">
            De hoje em diante: <strong>{up.synced || 0}</strong> no Google · <strong>{up.pending || 0}</strong> pendentes · <strong>{up.failed || 0}</strong> com falha
            {status.lastError && <span className="block text-red-600 mt-1">Último erro: {status.lastError}</span>}
          </p>
        )}
        <button type="button" onClick={() => call({ action: 'sync' }, 'sync')} disabled={busy !== '' || !status?.configured}
          className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 disabled:opacity-40">
          <RefreshCw size={13} className={busy === 'sync' ? 'animate-spin' : ''} />
          {busy === 'sync' ? 'Sincronizando...' : `Sincronizar agora${pending ? ` (${pending})` : ''}`}
        </button>
      </section>

      <section className="bg-white border border-brand-100 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Link2 size={16} className="text-brand-900" />
          <h2 className="text-sm font-semibold text-brand-900">2. Link da agenda (.ics)</h2>
        </div>
        <p className="text-xs text-brand-400 leading-relaxed">
          Link secreto com os agendamentos dos últimos 30 dias e dos próximos 4 meses, atualizado sozinho. Serve para qualquer app que aceite
          &quot;assinar agenda por URL&quot; ou importar arquivo .ics. Quem tiver o link vê os nomes dos clientes: não compartilhe.
        </p>
        {status?.feedUrl ? (
          <>
            <div className="flex flex-wrap gap-2">
              <input readOnly value={status.feedUrl} onFocus={(e) => e.target.select()} className="input-field text-xs flex-1 min-w-[220px] font-mono" />
              <button type="button" onClick={copy} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1.5">
                {copied ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}
              </button>
              <a href={status.feedUrl} className="btn-secondary text-xs py-2 px-4 flex items-center gap-1.5" download="agenda-vc-visagismo.ics">
                <Download size={13} /> Baixar .ics
              </a>
            </div>
            <button type="button" onClick={() => { if (window.confirm('Gerar um link novo? O link atual para de funcionar.')) void call({ action: 'feed' }, 'feed'); }}
              disabled={busy !== ''} className="text-[11px] text-brand-400 underline disabled:opacity-40">
              Gerar link novo (invalida o atual)
            </button>
          </>
        ) : (
          <button type="button" onClick={() => call({ action: 'feed' }, 'feed')} disabled={busy !== ''} className="btn-primary text-xs py-2 px-4 disabled:opacity-40">
            {busy === 'feed' ? 'Gerando...' : 'Gerar link da agenda'}
          </button>
        )}
      </section>

      <section className="bg-warm-50 border border-brand-100 p-5 space-y-2 text-xs text-brand-600 leading-relaxed">
        <h2 className="text-sm font-semibold text-brand-900">3. Como levar para o Avec</h2>
        <p><strong>Se o Avec tiver integração com Google Agenda:</strong> no Avec, conecte a conta Google que enxerga a agenda do salão. Os agendamentos chegam por ela.</p>
        <p><strong>Se o Avec aceitar agenda por link ou arquivo:</strong> cole o link do item 2 (ou envie o arquivo .ics baixado).</p>
        <p className="text-brand-400">
          Não encontrei documentação pública do Avec sobre importar agenda externa. Se nenhuma das opções aparecer no seu Avec,
          pergunte ao suporte deles: &quot;o Avec importa agenda do Google Agenda ou por link .ics?&quot;.
        </p>
      </section>

      {message && <p className="text-xs text-brand-600">{message}</p>}
    </div>
  );
}

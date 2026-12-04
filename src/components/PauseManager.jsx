import { useEffect, useState } from 'react';
import { Coffee, Trash2, X } from 'lucide-react';
import { dateToKey } from '../utils/dateFormatter';
import { RECURRENCE_OPTIONS, START_OPTIONS, TIME_OPTIONS, apiFetch, endSeries, hhmm, recurrenceLabel, shortDate, skippedMessage } from '../utils/apiFetch';

const field = 'w-full border border-brand-200 bg-white p-2.5 text-sm text-brand-900';
const labelCls = 'text-xs font-semibold text-brand-400 uppercase tracking-widest block mb-1';

// Almoço e pausas: bloqueiam a agenda (site, Vicky e painel), uma vez ou com recorrência.
export default function PauseManager({ date, staff, onClose, onChanged }) {
  const [form, setForm] = useState({
    label: 'Almoço', startDate: dateToKey(date), start: 12 * 60, end: 13 * 60,
    recurrence: 'once', endDate: '', professional: staff[0]?.name || '',
  });
  const [series, setSeries] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    const { ok, data } = await apiFetch('/api/booking-series?kind=pause');
    if (ok) setSeries(data.series || []);
  };
  useEffect(() => { queueMicrotask(() => { load().catch(() => {}); }); }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setError(''); setMessage('');
    const start = Number(form.start); const end = Number(form.end);
    if (end <= start) { setError('O fim precisa ser depois do início.'); return; }
    setBusy(true);
    try {
      const { ok, data } = await apiFetch('/api/booking-series', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'pause', label: form.label, professional: form.professional, recurrence: form.recurrence,
          startDate: form.startDate, endDate: form.recurrence === 'once' ? '' : form.endDate,
          timeSlot: start, duration: end - start,
        }),
      });
      if (!ok) throw new Error(data.error || 'Não foi possível salvar.');
      setMessage(`Pausa salva: ${data.created} horário(s) bloqueado(s).${skippedMessage(data.skipped)}`);
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item) => {
    const text = item.recurrence === 'once'
      ? `Excluir a pausa "${item.label}" de ${shortDate(item.start_date)}?`
      : `Excluir toda a série "${item.label}" (${recurrenceLabel(item.recurrence).toLowerCase()})? Os próximos bloqueios dela saem da agenda. Para tirar só um dia, cancele aquele horário na agenda.`;
    if (!window.confirm(text)) return;
    setBusy(true); setError('');
    try {
      const result = await endSeries(item.id);
      setMessage(`Série excluída. ${result.cancelled} bloqueio(s) removido(s) da agenda.`);
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.45)' }}>
      <div className="bg-white border border-brand-100 w-full max-w-md p-6 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-brand-900 text-sm tracking-wide flex items-center gap-2"><Coffee size={15} /> Almoço / pausa</h3>
          <button type="button" onClick={onClose} className="text-brand-300 hover:text-brand-900" aria-label="Fechar"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className={labelCls}>Descrição</label>
            <input className={field} value={form.label} maxLength={60} onChange={set('label')} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-3 sm:col-span-1">
              <label className={labelCls}>Data</label>
              <input type="date" className={field} value={form.startDate} onChange={set('startDate')} required />
            </div>
            <div>
              <label className={labelCls}>Início</label>
              <select className={field} value={form.start} onChange={set('start')}>
                {START_OPTIONS.map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Fim</label>
              <select className={field} value={form.end} onChange={set('end')}>
                {TIME_OPTIONS.map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Repetir</label>
            <select className={field} value={form.recurrence} onChange={set('recurrence')}>
              {RECURRENCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {form.recurrence !== 'once' && (
            <div>
              <label className={labelCls}>Até quando (opcional)</label>
              <input type="date" className={field} value={form.endDate} min={form.startDate} onChange={set('endDate')} />
              <p className="text-[11px] text-brand-300 mt-1">Sem data final, a agenda fica sempre bloqueada pelos próximos 3 meses e renova sozinha.</p>
            </div>
          )}
          <div>
            <label className={labelCls}>Profissional</label>
            <select className={field} value={form.professional} onChange={set('professional')} required>
              {staff.map((m) => <option key={m.id || m.name} value={m.name}>{m.name}</option>)}
            </select>
          </div>
          {error && <p role="alert" className="text-red-600 text-xs">{error}</p>}
          {message && <p className="text-green-700 text-xs">{message}</p>}
          <button type="submit" disabled={busy} className="btn-primary w-full py-2.5 text-sm disabled:opacity-50">
            {busy ? 'Salvando…' : 'Bloquear horário'}
          </button>
        </form>

        <div className="mt-6">
          <p className={labelCls}>Pausas ativas</p>
          {!series.length && <p className="text-xs text-brand-300">Nenhuma pausa cadastrada.</p>}
          <ul className="divide-y divide-brand-50 border border-brand-50">
            {series.map((item) => (
              <li key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-xs text-brand-900">
                  <strong>{item.label}</strong> · {hhmm(item.time_slot)}–{hhmm(item.time_slot + item.duration)} · {item.professional_name}
                  <span className="block text-brand-400">
                    {recurrenceLabel(item.recurrence)}{item.recurrence === 'once' ? ` (${shortDate(item.start_date)})` : ` desde ${shortDate(item.start_date)}${item.end_date ? ` até ${shortDate(item.end_date)}` : ''}`}
                    {item.nextDate ? ` · próxima ${shortDate(item.nextDate)}` : ''}
                  </span>
                </span>
                <button type="button" onClick={() => remove(item)} disabled={busy} className="text-brand-300 hover:text-red-600 p-1" aria-label="Excluir pausa">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

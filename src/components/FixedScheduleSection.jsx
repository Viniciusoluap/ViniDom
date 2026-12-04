import { useEffect, useMemo, useState } from 'react';
import { Repeat, Trash2 } from 'lucide-react';
import { SERVICES } from '../utils/constants';
import { dateToKey } from '../utils/dateFormatter';
import { RECURRENCE_OPTIONS, START_OPTIONS, apiFetch, endSeries, hhmm, recurrenceLabel, shortDate, skippedMessage } from '../utils/apiFetch';

const field = 'w-full border border-brand-200 bg-white p-2 text-sm text-brand-900';
const labelCls = 'text-[11px] font-semibold text-brand-400 uppercase tracking-widest block mb-1';
const digits = (v) => String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const BOOKABLE = SERVICES.filter((s) => s.category !== 'Bloqueio');
const RECURRING = RECURRENCE_OPTIONS.filter((o) => o.value !== 'once');

// Horário fixo de cliente fiel: gera os agendamentos sozinho (sem data final, mantém os próximos 60 dias).
export default function FixedScheduleSection({ clientName, clientPhone, bookings = [], staff = [], onChanged }) {
  const mine = useMemo(() => bookings
    .filter((b) => b.status !== 'cancelled' && !(b.services || []).some((s) => s?.category === 'Bloqueio'))
    .filter((b) => (clientPhone ? digits(b.client?.phone ?? b.clientPhone ?? b.client_phone) === digits(clientPhone)
      : String(b.client?.name ?? b.clientName ?? '').trim().toLowerCase() === String(clientName).trim().toLowerCase()))
    .sort((a, b) => `${b.dateKey}${String(b.timeSlot).padStart(4, '0')}`.localeCompare(`${a.dateKey}${String(a.timeSlot).padStart(4, '0')}`)),
  [bookings, clientName, clientPhone]);
  const last = mine[0];

  const [open, setOpen] = useState(false);
  const [series, setSeries] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => ({
    recurrence: 'weekly',
    startDate: dateToKey(new Date()),
    timeSlot: last?.timeSlot ?? 10 * 60,
    serviceIds: (last?.services || []).map((s) => s.id).filter((id) => BOOKABLE.some((b) => b.id === id)),
    professional: last?.professional || staff[0]?.name || '',
    endDate: '',
  }));

  const matches = (item) => (clientPhone ? digits(item.client_phone) === digits(clientPhone)
    : !item.client_phone && String(item.client_name).trim().toLowerCase() === String(clientName).trim().toLowerCase());

  const load = async () => {
    const { ok, data } = await apiFetch('/api/booking-series?kind=client');
    if (ok) setSeries((data.series || []).filter(matches));
  };
  useEffect(() => { queueMicrotask(() => { load().catch(() => {}); }); }, [clientName, clientPhone]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggleService = (id) => setForm((f) => ({
    ...f, serviceIds: f.serviceIds.includes(id) ? f.serviceIds.filter((x) => x !== id) : [...f.serviceIds, id],
  }));

  const submit = async () => {
    setError(''); setMessage('');
    if (!form.serviceIds.length) { setError('Escolha ao menos um serviço.'); return; }
    setBusy(true);
    try {
      const { ok, data } = await apiFetch('/api/booking-series', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'client', clientName, clientPhone: clientPhone || '', serviceIds: form.serviceIds,
          professional: form.professional, recurrence: form.recurrence, startDate: form.startDate,
          endDate: form.endDate, timeSlot: Number(form.timeSlot),
        }),
      });
      if (!ok) throw new Error(data.error || 'Não foi possível salvar.');
      setMessage(`Horário fixo criado: ${data.created} agendamento(s).${skippedMessage(data.skipped)}`);
      setOpen(false);
      await Promise.all([load(), onChanged?.()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item) => {
    if (!window.confirm('Encerrar este horário fixo? Os próximos agendamentos dele serão cancelados. Para mudar dia ou horário, encerre e crie um novo.')) return;
    setBusy(true); setError('');
    try {
      const result = await endSeries(item.id);
      setMessage(`Horário fixo encerrado. ${result.cancelled} agendamento(s) futuro(s) cancelado(s).`);
      await Promise.all([load(), onChanged?.()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-brand-100 pt-4 mt-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-brand-900 uppercase tracking-widest flex items-center gap-1.5"><Repeat size={13} /> Horário fixo</p>
        {!open && <button type="button" onClick={() => setOpen(true)} className="text-xs text-brand-900 underline">Criar horário fixo</button>}
      </div>
      {series.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2 border border-brand-50 px-3 py-2 mb-2">
          <span className="text-xs text-brand-900">
            {recurrenceLabel(item.recurrence)} às {hhmm(item.time_slot)} · {(item.services || []).map((s) => s.name).join(' + ')} · {item.professional_name}
            <span className="block text-brand-400">
              Desde {shortDate(item.start_date)}{item.end_date ? ` até ${shortDate(item.end_date)}` : ' (sem data final)'}{item.nextDate ? ` · próximo ${shortDate(item.nextDate)}` : ''}
            </span>
            {(item.skipped_dates || []).length > 0 && (
              <span className="block text-amber-700">
                Não marcado (horário ocupado): {item.skipped_dates.slice(0, 6).map(shortDate).join(', ')}{item.skipped_dates.length > 6 ? '…' : ''}
              </span>
            )}
          </span>
          <button type="button" onClick={() => remove(item)} disabled={busy} className="text-brand-300 hover:text-red-600 p-1" aria-label="Encerrar horário fixo"><Trash2 size={14} /></button>
        </div>
      ))}
      {!series.length && !open && <p className="text-[11px] text-brand-300">Para clientes fiéis: o sistema agenda sozinho na frequência escolhida.</p>}
      {open && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Frequência</label>
              <select className={field} value={form.recurrence} onChange={set('recurrence')}>
                {RECURRING.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Primeira data</label>
              <input type="date" className={field} value={form.startDate} onChange={set('startDate')} />
            </div>
            <div>
              <label className={labelCls}>Horário</label>
              <select className={field} value={form.timeSlot} onChange={set('timeSlot')}>
                {START_OPTIONS.map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Profissional</label>
              <select className={field} value={form.professional} onChange={set('professional')}>
                {staff.map((m) => <option key={m.id || m.name} value={m.name}>{m.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Serviço{last ? ' (sugerido o último)' : ''}</label>
            <div className="flex flex-wrap gap-1.5">
              {BOOKABLE.map((s) => (
                <button key={s.id} type="button" onClick={() => toggleService(s.id)}
                  className={`text-[11px] px-2 py-1 border ${form.serviceIds.includes(s.id) ? 'bg-brand-900 text-white border-brand-900' : 'border-brand-200 text-brand-900'}`}>
                  {s.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelCls}>Data final (opcional)</label>
            <input type="date" className={field} value={form.endDate} min={form.startDate} onChange={set('endDate')} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={submit} disabled={busy} className="btn-primary flex-1 py-2 text-xs disabled:opacity-50">{busy ? 'Criando…' : 'Criar horário fixo'}</button>
            <button type="button" onClick={() => setOpen(false)} className="btn-secondary flex-1 py-2 text-xs">Fechar</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-red-600 text-xs mt-2">{error}</p>}
      {message && <p className="text-green-700 text-xs mt-2">{message}</p>}
    </div>
  );
}

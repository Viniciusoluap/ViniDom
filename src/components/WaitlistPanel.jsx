import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListOrdered, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { SERVICES } from '../utils/constants';
import { dateToKey } from '../utils/dateFormatter';
import { apiFetch, hhmm, shortDate } from '../utils/apiFetch';

const field = 'w-full border border-brand-200 bg-white p-2.5 text-sm text-brand-900';
const labelCls = 'text-xs font-semibold text-brand-400 uppercase tracking-widest block mb-1';
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const STATUS = {
  waiting:   { label: 'Aguardando vaga', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  offered:   { label: 'Vaga oferecida',  cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  booked:    { label: 'Encaixado',       cls: 'bg-green-50 text-green-700 border-green-200' },
  cancelled: { label: 'Saiu da lista',   cls: 'bg-brand-50 text-brand-400 border-brand-100' },
  expired:   { label: 'Dia passou',      cls: 'bg-brand-50 text-brand-400 border-brand-100' },
};

const weekday = (key) => WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()];
const timeOf = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' });
const phoneOf = (digits) => (digits?.length === 11 ? `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}` : digits || '');
const servicesOf = (list) => (list || []).map((s) => s.name).join(' + ');

// Lista de espera: quem pediu encaixe, por dia, na ordem em que entrou (a vaga é oferecida nessa ordem).
export default function WaitlistPanel({ staff = [] }) {
  const [data, setData] = useState({ entries: [], offers: [], openings: [], today: dateToKey(new Date()) });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const { ok, data: payload } = await apiFetch('/api/waitlist');
      if (!ok) throw new Error(payload?.error || 'Não foi possível carregar a lista de espera.');
      setData(payload);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 60_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  const remove = async (entry) => {
    if (!window.confirm(`Tirar ${entry.client_name} da lista de espera de ${shortDate(entry.date_key)}?`)) return;
    const { ok, data: payload } = await apiFetch('/api/waitlist', { method: 'POST', body: JSON.stringify({ action: 'remove', id: entry.id }) });
    if (!ok) { setError(payload?.error || 'Não foi possível remover.'); return; }
    load();
  };

  const pendingOffer = useMemo(() => {
    const map = new Map();
    for (const offer of data.offers) if (offer.status === 'pending') map.set(offer.entry_id, offer);
    return map;
  }, [data.offers]);

  const groups = useMemo(() => {
    const active = data.entries.filter((e) => showOld || ((e.status === 'waiting' || e.status === 'offered' || e.status === 'booked') && e.date_key >= data.today));
    const byDay = new Map();
    for (const entry of active) {
      if (!byDay.has(entry.date_key)) byDay.set(entry.date_key, []);
      byDay.get(entry.date_key).push(entry);
    }
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [data.entries, data.today, showOld]);

  const waitingCount = data.entries.filter((e) => (e.status === 'waiting' || e.status === 'offered') && e.date_key >= data.today).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-brand-900 flex items-center gap-2"><ListOrdered size={18} /> Lista de espera</h2>
          <p className="text-xs text-brand-400 mt-1">
            {waitingCount} {waitingCount === 1 ? 'cliente aguardando' : 'clientes aguardando'}. Quando alguém cancela ou falta, a vaga é oferecida
            pelo WhatsApp um por vez, nesta ordem; cada um tem 20 minutos para responder SIM.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 px-3 py-2 bg-brand-900 text-white text-xs font-semibold uppercase tracking-widest">
            <Plus size={14} /> Adicionar
          </button>
          <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 border border-brand-200 text-brand-700 text-xs font-semibold uppercase tracking-widest" aria-label="Atualizar">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {loading ? (
        <p className="text-sm text-brand-400">Carregando...</p>
      ) : groups.length === 0 ? (
        <div className="border border-dashed border-brand-200 p-6 text-center text-sm text-brand-400">
          Ninguém na lista de espera. A Vicky coloca aqui quem pedir encaixe (com a confirmação do cliente).
        </div>
      ) : (
        groups.map(([dateKey, entries]) => (
          <div key={dateKey} className="border border-brand-100 bg-white">
            <div className="px-4 py-2.5 bg-brand-50 border-b border-brand-100 text-sm font-semibold text-brand-900">
              {weekday(dateKey)}, {shortDate(dateKey)}
            </div>
            <ul className="divide-y divide-brand-100">
              {entries.map((entry, index) => {
                const status = STATUS[entry.status] || STATUS.waiting;
                const offer = pendingOffer.get(entry.id);
                return (
                  <li key={entry.id} className="px-4 py-3 flex items-start gap-3">
                    <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full bg-brand-900 text-white text-xs flex items-center justify-center">{index + 1}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-brand-900 text-sm">{entry.client_name}</span>
                        <span className={`text-[11px] px-2 py-0.5 border ${status.cls}`}>{status.label}</span>
                      </div>
                      <p className="text-xs text-brand-500 mt-0.5">
                        {phoneOf(entry.phone_digits)} · {servicesOf(entry.services)}{entry.professional_name ? ` · com ${entry.professional_name}` : ''}
                      </p>
                      {entry.notes && <p className="text-xs text-brand-400 mt-0.5">Obs.: {entry.notes}</p>}
                      {offer && (
                        <p className="text-xs text-blue-700 mt-0.5">
                          Oferecido {hhmm(offer.time_slot)} com {offer.professional_name} · responde até {timeOf(offer.expires_at)}
                        </p>
                      )}
                      <p className="text-[11px] text-brand-300 mt-0.5">Entrou em {new Date(entry.created_at).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' })}</p>
                    </div>
                    {(entry.status === 'waiting' || entry.status === 'offered') && (
                      <button onClick={() => remove(entry)} className="p-2 text-brand-400 hover:text-red-600" aria-label="Tirar da lista">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}

      <label className="flex items-center gap-2 text-xs text-brand-500">
        <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} />
        Mostrar também quem saiu da lista e dias que já passaram
      </label>

      {adding && <AddEntry staff={staff} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function AddEntry({ staff, onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', phone: '', dateKey: dateToKey(new Date()), serviceIds: [], professional: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggle = (id) => setForm((f) => ({ ...f, serviceIds: f.serviceIds.includes(id) ? f.serviceIds.filter((x) => x !== id) : [...f.serviceIds, id] }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { ok, data } = await apiFetch('/api/waitlist', { method: 'POST', body: JSON.stringify({ action: 'add', ...form }) });
      if (!ok) throw new Error(data?.error || 'Não foi possível adicionar.');
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="bg-white w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg text-brand-900">Adicionar à lista de espera</h3>
          <button type="button" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </div>
        <div><label className={labelCls}>Nome</label><input className={field} value={form.name} onChange={set('name')} required /></div>
        <div><label className={labelCls}>WhatsApp com DDD</label><input className={field} value={form.phone} onChange={set('phone')} inputMode="tel" placeholder="(99) 99999-9999" required /></div>
        <div><label className={labelCls}>Dia</label><input type="date" className={field} value={form.dateKey} onChange={set('dateKey')} required /></div>
        <div>
          <label className={labelCls}>Serviços</label>
          <div className="max-h-40 overflow-y-auto border border-brand-200 divide-y divide-brand-100">
            {SERVICES.map((s) => (
              <label key={s.id} className="flex items-center gap-2 px-2.5 py-2 text-sm text-brand-900">
                <input type="checkbox" checked={form.serviceIds.includes(s.id)} onChange={() => toggle(s.id)} /> {s.name}
              </label>
            ))}
          </div>
        </div>
        <div>
          <label className={labelCls}>Profissional</label>
          <select className={field} value={form.professional} onChange={set('professional')}>
            <option value="">Tanto faz</option>
            {staff.map((m) => <option key={m.id || m.name} value={m.name}>{m.name}</option>)}
          </select>
        </div>
        <div><label className={labelCls}>Observação (opcional)</label><input className={field} value={form.notes} onChange={set('notes')} placeholder="Ex.: prefere de manhã" /></div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full py-3 bg-brand-900 text-white text-xs font-semibold uppercase tracking-widest disabled:opacity-50">
          {busy ? 'Salvando...' : 'Adicionar'}
        </button>
      </form>
    </div>
  );
}

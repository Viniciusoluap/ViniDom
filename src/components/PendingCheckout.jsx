import { useMemo, useState } from 'react';
import { AlertTriangle, Check, UserX, X } from 'lucide-react';
import { pendingCheckout } from '../utils/pendingCheckout';
import { shortDate, hhmm } from '../utils/apiFetch';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const weekday = (key) => WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()];

// Aviso + janela de baixa em lote: atendimentos que já passaram e continuam "confirmados".
export default function PendingCheckout({ bookings, onBulkUpdate, compact = false }) {
  const pending = useMemo(() => pendingCheckout(bookings), [bookings]);
  const [open, setOpen] = useState(false);
  if (!pending.length || !onBulkUpdate) return null;

  return (
    <>
      <div className={`border border-amber-200 bg-amber-50 ${compact ? 'p-3' : 'p-4'} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-start gap-2 text-sm text-amber-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            <strong>{pending.length} {pending.length === 1 ? 'atendimento passado está' : 'atendimentos passados estão'} sem baixa.</strong>{' '}
            A receita só conta quem foi marcado como Atendido.
          </span>
        </div>
        <button onClick={() => setOpen(true)} className="px-4 py-2 bg-brand-900 text-white text-xs font-semibold uppercase tracking-widest">
          Dar baixa
        </button>
      </div>
      {open && <CheckoutModal pending={pending} onBulkUpdate={onBulkUpdate} onClose={() => setOpen(false)} />}
    </>
  );
}

function CheckoutModal({ pending, onBulkUpdate, onClose }) {
  const [selected, setSelected] = useState(() => new Set(pending.map((b) => b.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const groups = useMemo(() => {
    const map = new Map();
    for (const b of pending) {
      if (!map.has(b.dateKey)) map.set(b.dateKey, []);
      map.get(b.dateKey).push(b);
    }
    return [...map.entries()];
  }, [pending]);

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleDay = (items) => setSelected((prev) => {
    const next = new Set(prev);
    const all = items.every((b) => next.has(b.id));
    items.forEach((b) => (all ? next.delete(b.id) : next.add(b.id)));
    return next;
  });
  const allSelected = selected.size === pending.length;

  const apply = async (status) => {
    const ids = pending.filter((b) => selected.has(b.id)).map((b) => b.id);
    if (!ids.length) return;
    const label = status === 'attended' ? 'Atendido' : 'Faltou';
    if (!window.confirm(`Marcar ${ids.length} atendimento${ids.length > 1 ? 's' : ''} como "${label}"?`)) return;
    setBusy(true); setError('');
    try {
      await onBulkUpdate(ids, status);
      setDone(`${ids.length} marcado${ids.length > 1 ? 's' : ''} como ${label}.`);
      setSelected(new Set());
    } catch (err) {
      setError(err?.message || 'Não foi possível salvar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white w-full sm:max-w-lg max-h-[90vh] flex flex-col">
        <div className="p-4 border-b border-brand-100 flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg text-brand-900">Dar baixa nos atendimentos</h3>
            <p className="text-xs text-brand-400">Marque quem veio como Atendido e quem não veio como Faltou.</p>
          </div>
          <button onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </div>

        <label className="px-4 py-2 border-b border-brand-50 flex items-center gap-2 text-xs text-brand-500">
          <input type="checkbox" className="w-4 h-4 accent-brand-900" checked={allSelected}
            onChange={() => setSelected(allSelected ? new Set() : new Set(pending.map((b) => b.id)))} />
          {selected.size} de {pending.length} selecionados
        </label>

        <div className="flex-1 overflow-y-auto">
          {groups.map(([dateKey, items]) => (
            <div key={dateKey}>
              <button type="button" onClick={() => toggleDay(items)}
                className="w-full text-left px-4 py-2 bg-brand-50 text-xs font-semibold text-brand-700 uppercase tracking-widest">
                {weekday(dateKey)} {shortDate(dateKey)} · {items.length}
              </button>
              {items.map((b) => (
                <label key={b.id} className="px-4 py-2.5 flex items-center gap-3 border-b border-brand-50 text-sm cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-brand-900" checked={selected.has(b.id)} onChange={() => toggle(b.id)} />
                  <span className="w-12 text-brand-400 tabular-nums">{hhmm(b.timeSlot || 0)}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-brand-900 truncate">{b.client?.name || 'Cliente'}</span>
                    <span className="block text-xs text-brand-400 truncate">
                      {(b.services || []).map((s) => s.name).join(' + ')}{b.professional ? ` · ${b.professional}` : ''}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-brand-100 space-y-2">
          {error && <p className="text-sm text-red-600">{error}</p>}
          {done && <p className="text-sm text-green-700">{done}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button disabled={busy || !selected.size} onClick={() => apply('attended')}
              className="flex items-center justify-center gap-1.5 py-3 bg-green-700 text-white text-xs font-semibold uppercase tracking-widest disabled:opacity-40">
              <Check size={14} /> Atendido
            </button>
            <button disabled={busy || !selected.size} onClick={() => apply('no_show')}
              className="flex items-center justify-center gap-1.5 py-3 border border-red-300 text-red-700 text-xs font-semibold uppercase tracking-widest disabled:opacity-40">
              <UserX size={14} /> Faltou
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

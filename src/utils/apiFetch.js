import { supabase } from '../lib/supabase';

// fetch autenticado com a sessão do painel.
export async function apiFetch(url, options = {}) {
  if (!supabase) throw new Error('Supabase Auth não está configurado.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Faça login novamente.');
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
}

export const RECURRENCE_OPTIONS = [
  { value: 'once', label: 'Só neste dia' },
  { value: 'daily', label: 'Todos os dias em que o salão abre' },
  { value: 'weekly', label: 'Toda semana' },
  { value: 'biweekly', label: 'A cada 15 dias' },
  { value: 'monthly', label: 'Todo mês' },
];

export const recurrenceLabel = (value) => RECURRENCE_OPTIONS.find((o) => o.value === value)?.label || value;

// Horários de 10 em 10 minutos. O dia vai das 9h às 19h: nada começa às 19h.
export const TIME_OPTIONS = Array.from({ length: (19 - 9) * 6 + 1 }, (_, i) => 9 * 60 + i * 10);
export const START_OPTIONS = TIME_OPTIONS.filter((t) => t < 19 * 60);

export const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export const shortDate = (key) => (key ? `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}` : '');

export function skippedMessage(skipped = []) {
  if (!skipped.length) return '';
  const list = skipped.slice(0, 8).map(shortDate).join(', ');
  return ` Não criei em ${skipped.length} data(s) porque o horário já estava ocupado: ${list}${skipped.length > 8 ? '…' : ''}.`;
}

export async function endSeries(id) {
  const { ok, data } = await apiFetch(`/api/booking-series?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!ok) throw new Error(data.error || 'Não foi possível encerrar.');
  return data;
}

// Atendimentos que já terminaram e continuam "confirmados": precisam de baixa (Atendido ou Faltou)
// para entrar na receita da Contabilidade. Bloqueios/pausas ficam de fora.
export const isBlockBooking = (b) => (b.services || []).some((s) => s?.category === 'Bloqueio');

const pad = (n) => String(n).padStart(2, '0');
const localKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function pendingCheckout(bookings, now = new Date()) {
  const todayKey = localKey(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  return (bookings || [])
    .filter((b) => b.status === 'confirmed' && !isBlockBooking(b) && b.dateKey)
    .filter((b) => {
      if (b.dateKey < todayKey) return true;
      if (b.dateKey > todayKey) return false;
      const duration = b.operationalDuration || b.totalDuration || 0;
      return (b.timeSlot ?? 0) + duration <= minutes;
    })
    .sort((a, b) => (a.dateKey === b.dateKey ? (a.timeSlot ?? 0) - (b.timeSlot ?? 0) : a.dateKey.localeCompare(b.dateKey)));
}

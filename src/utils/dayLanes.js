// Visão Dia: atendimentos que se sobrepõem (ex.: profissionais diferentes no mesmo horário)
// ficam lado a lado. Devolve { [id]: { lane, lanes } } — coluna e total de colunas do grupo.
export const durationOf = (b) => b.operationalDuration || (b.totalDuration === 90 ? 120 : b.totalDuration) || 30;

export function dayLanes(bookings) {
  const items = [...bookings].sort((a, b) => a.timeSlot - b.timeSlot || durationOf(b) - durationOf(a));
  const out = {};
  let group = [];
  let groupEnd = -1;
  let laneEnds = [];
  const close = () => {
    const lanes = laneEnds.length || 1;
    group.forEach((id) => { out[id].lanes = lanes; });
    group = []; laneEnds = [];
  };
  for (const b of items) {
    const start = b.timeSlot;
    const end = start + durationOf(b);
    if (start >= groupEnd) { close(); groupEnd = -1; }
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(end); } else laneEnds[lane] = end;
    out[b.id] = { lane, lanes: 1 };
    group.push(b.id);
    groupEnd = Math.max(groupEnd, end);
  }
  close();
  return out;
}

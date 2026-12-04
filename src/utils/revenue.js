// Regras únicas de contagem (M1/M2): todas as telas usam as mesmas.
// - bloqueio/pausa nunca conta;
// - "agendado" = não cancelado e não faltou;
// - receita realizada = Atendido; receita prevista = confirmado (ainda sem baixa);
// - visita = agendado com data até hoje.
export const isBlock = (b) => (b.services || []).some((s) => s?.category === 'Bloqueio');
export const isScheduled = (b) => !isBlock(b) && b.status !== 'cancelled' && b.status !== 'no_show';
export const isRealized = (b) => !isBlock(b) && b.status === 'attended';
export const isForecast = (b) => !isBlock(b) && b.status === 'confirmed';
export const priceOf = (b) => b.totalPrice ?? b.service?.price ?? 0;
export const sumPrice = (list) => list.reduce((s, b) => s + priceOf(b), 0);

const pad = (n) => String(n).padStart(2, '0');
export const todayKey = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const keyOf = (b) => b.dateKey || String(b.date || '').slice(0, 10);
export const isVisit = (b, today = todayKey()) => isScheduled(b) && Boolean(keyOf(b)) && keyOf(b) <= today;
// Mês/ano pelo dateKey (não pelo campo date, que muda de formato entre site, painel e Vicky).
export const inMonth = (b, year, month) => keyOf(b).slice(0, 7) === `${year}-${pad(month + 1)}`;
export const inYear = (b, year) => keyOf(b).slice(0, 4) === String(year);

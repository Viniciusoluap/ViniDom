import crypto from 'node:crypto';
import { readSetting } from './_whatsapp.js';
import { addDaysToKey, localNow } from '../src/server/agentUtils.js';
import { getAdminClient } from '../src/server/supabaseServer.js';

// Agenda no formato iCalendar (.ics), por link secreto: qualquer app de agenda (Google, Apple, Avec...)
// consegue assinar. Traz os agendamentos dos últimos 30 dias e dos próximos 120.
const pad = (n) => String(n).padStart(2, '0');
const esc = (text) => String(text || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line) => {
  const out = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ` ${rest.slice(74)}`; }
  out.push(rest);
  return out.join('\r\n');
};
const localStamp = (dateKey, minutes) => `${dateKey.replace(/-/g, '')}T${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`;

export function buildIcs(rows, { timeZone = 'America/Fortaleza', now = new Date() } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vinicius Cavalcante Visagismo//Agenda//PT-BR', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'X-WR-CALNAME:Agenda VC Visagismo', `X-WR-TIMEZONE:${timeZone}`,
  ];
  for (const row of rows) {
    const duration = Number(row.operational_duration || row.total_duration || 30);
    const services = (row.services || []).map((s) => s?.name).filter(Boolean).join(' + ');
    const isBlock = (row.services || []).some((s) => s?.category === 'Bloqueio');
    const summary = isBlock ? `${row.client_name || 'Bloqueio'} (bloqueio)` : `${row.client_name || 'Cliente'} — ${services || 'Atendimento'}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${row.id}@vcvisagismo.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${timeZone}:${localStamp(row.date_key, row.time_slot)}`,
      `DTEND;TZID=${timeZone}:${localStamp(row.date_key, row.time_slot + duration)}`,
      fold(`SUMMARY:${esc(row.professional_name ? `${summary} · ${row.professional_name}` : summary)}`),
      fold(`DESCRIPTION:${esc([
        `Cliente: ${row.client_name || ''}`,
        row.client_phone ? `WhatsApp: ${row.client_phone}` : '',
        services ? `Serviços: ${services}` : '',
        row.professional_name ? `Profissional: ${row.professional_name}` : '',
      ].filter(Boolean).join('\n'))}`),
      `STATUS:${row.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export default async function handler(req, res) {
  const supabase = getAdminClient();
  if (!supabase) return res.status(503).send('Indisponível');
  const feed = (await readSetting(supabase, 'calendar_feed')) || {};
  const given = String(req.query?.k || '');
  const ok = feed.token && given.length === feed.token.length
    && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(feed.token));
  if (!ok) return res.status(404).send('Não encontrado');
  const today = localNow().dateKey;
  const { data, error } = await supabase.from('bookings')
    .select('id, services, date_key, time_slot, total_duration, operational_duration, client_name, client_phone, professional_name, status')
    .gte('date_key', addDaysToKey(today, -30))
    .lte('date_key', addDaysToKey(today, 120))
    .neq('status', 'cancelled')
    .order('date_key')
    .limit(3000);
  if (error) return res.status(500).send('Erro');
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', 'inline; filename="agenda-vc-visagismo.ics"');
  return res.status(200).send(buildIcs(data || []));
}

import { deleteCalendarEvent, upsertCalendarEvent } from './_calendar.js';
import { publicBookingFromRow } from '../src/server/supabaseServer.js';
import { localNow } from '../src/server/agentUtils.js';

function syncError(error) {
  return String(error?.message || 'Falha de sincronização.').replace(/\s+/g, ' ').slice(0, 240);
}

async function updateSyncState(supabase, id, patch) {
  await supabase.from('bookings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
}

// Envia ao Google Agenda os agendamentos de hoje em diante que ainda não foram (ou falharam)
// e apaga os eventos dos cancelados.
export async function reconcileCalendar(supabase, config, { limit = 100 } = {}) {
  const today = localNow().dateKey;
  const [pendingResult, cancelledResult] = await Promise.all([
    supabase.from('bookings').select('*')
      .in('calendar_sync_status', ['pending', 'failed'])
      .neq('status', 'cancelled')
      .gte('date_key', today)
      .order('date_key', { ascending: true })
      .limit(limit),
    supabase.from('bookings').select('*')
      .eq('status', 'cancelled')
      .neq('calendar_sync_status', 'cancelled')
      .not('google_event_id', 'is', null)
      .order('updated_at', { ascending: true })
      .limit(limit),
  ]);
  if (pendingResult.error) throw new Error(pendingResult.error.message);

  const summary = { attempted: 0, synced: 0, cancelled: 0, failed: 0, errors: [] };
  for (const row of pendingResult.data || []) {
    summary.attempted += 1;
    try {
      const event = await upsertCalendarEvent(publicBookingFromRow(row), config);
      await updateSyncState(supabase, row.id, {
        google_calendar_id: config.calendarId,
        google_event_id: event.id,
        calendar_sync_status: 'synced',
        calendar_sync_error: null,
        calendar_synced_at: new Date().toISOString(),
      });
      summary.synced += 1;
    } catch (error) {
      const message = syncError(error);
      await updateSyncState(supabase, row.id, { calendar_sync_status: 'failed', calendar_sync_error: message });
      summary.failed += 1;
      if (summary.errors.length < 3) summary.errors.push(message);
    }
  }

  for (const row of cancelledResult.data || []) {
    summary.attempted += 1;
    try {
      await deleteCalendarEvent(row.google_event_id, config);
      await updateSyncState(supabase, row.id, {
        google_calendar_id: config.calendarId,
        google_event_id: null,
        calendar_sync_status: 'cancelled',
        calendar_sync_error: null,
        calendar_synced_at: new Date().toISOString(),
      });
      summary.cancelled += 1;
    } catch (error) {
      await updateSyncState(supabase, row.id, { calendar_sync_status: 'failed', calendar_sync_error: syncError(error) });
      summary.failed += 1;
    }
  }
  return summary;
}

import { useState, useCallback, useEffect } from 'react';
import {
  getAllBookings,
  cancelBooking as svcCancel,
  updateBookingStatus as svcUpdateStatus,
  bulkUpdateStatus as svcBulkUpdateStatus,
  updateBooking as svcUpdateBooking,
  editBookingServices as svcEditServices,
  updateClientByPhone as svcUpdate,
  deleteClientByPhone as svcDelete,
} from '../utils/bookingService';
import { supabase } from '../lib/supabase';
import { dateToKey } from '../utils/dateFormatter';
import { apiFetch } from '../utils/apiFetch';

// Vaga liberada (cancelado ou faltou): a lista de espera oferece na hora, sem esperar o cron.
const triggerWaitlist = () => { apiFetch('/api/waitlist', { method: 'POST', body: JSON.stringify({ action: 'process' }) }).catch(() => {}); };

export function useBookings(enabled = true) {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(null);

  useEffect(() => {
    let cancelled = false;

    if (!enabled) {
      queueMicrotask(() => {
        if (cancelled) return;
        setBookings([]);
        setError(null);
        setLoading(false);
      });
      return () => { cancelled = true; };
    }

    // silent: atualização em segundo plano, sem a tela de "Carregando".
    const load = async (silent = false) => {
      if (!silent) { setLoading(true); setError(null); }
      try {
        const data = await getAllBookings();
        if (!cancelled) setBookings(data);
      } catch (err) {
        console.error('[useBookings] load:', err);
        if (!cancelled) setError(err instanceof Error ? err.message : 'Não foi possível carregar os agendamentos.');
      } finally {
        if (!cancelled && !silent) setLoading(false);
      }
    };

    void load();

    if (supabase) {
      // M3: o painel se atualiza sozinho com reservas novas do site e da Vicky — realtime quando houver,
      // e sempre também a cada 30 s e ao voltar para a aba (o realtime às vezes "conecta" sem entregar nada).
      const refresh = () => { if (!cancelled) void load(true); };
      const channel = supabase
        .channel('bookings-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, refresh)
        .subscribe();
      const pollId = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 30000);
      const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('focus', refresh);

      // Keepalive: ping a cada 4 min para evitar pausa do Supabase no plano gratuito
      const keepaliveId = setInterval(() => {
        supabase.from('bookings').select('id').limit(1).then(() => {});
      }, 4 * 60 * 1000);

      return () => {
        cancelled = true;
        supabase.removeChannel(channel);
        clearInterval(keepaliveId);
        clearInterval(pollId);
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('focus', refresh);
      };
    }

    // Sem Supabase: localStorage é local, sem necessidade de sync
    return () => { cancelled = true; };
  }, [enabled]);

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getAllBookings();
      setBookings(data);
    } catch (err) {
      console.error('[useBookings] reload:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os agendamentos.');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  const cancelBooking = useCallback(async (id) => {
    await svcCancel(id);
    triggerWaitlist();
    setBookings(prev => prev.map(b => b.id === id ? { ...b, status: 'cancelled' } : b));
  }, []);

  const updateBookingStatus = useCallback(async (id, status) => {
    await svcUpdateStatus(id, status);
    if (status === 'cancelled' || status === 'no_show') triggerWaitlist();
    setBookings(prev => prev.map(b => b.id === id ? { ...b, status } : b));
  }, []);

  const bulkUpdateStatus = useCallback(async (ids, status) => {
    await svcBulkUpdateStatus(ids, status);
    const set = new Set(ids);
    setBookings(prev => prev.map(b => set.has(b.id) ? { ...b, status } : b));
  }, []);

  const editBookingServices = useCallback(async (id, serviceIds) => {
    const patch = await svcEditServices(id, serviceIds);
    setBookings(prev => prev.map(b => b.id === id ? { ...b, ...patch } : b));
  }, []);

  const updateBooking = useCallback(async (id, patch) => {
    await svcUpdateBooking(id, patch);
    setBookings(prev => prev.map(b => b.id === id ? { ...b, ...patch } : b));
  }, []);

  const getTodayBookings = useCallback(() => {
    const key = dateToKey(new Date());
    return bookings.filter(b => b.dateKey === key && b.status !== 'cancelled');
  }, [bookings]);

  const getMonthBookings = useCallback((year, month) => {
    return bookings.filter(b => {
      if (b.status === 'cancelled') return false;
      const d = new Date(b.date);
      return d.getFullYear() === year && d.getMonth() === month;
    });
  }, [bookings]);

  const getMostBookedService = useCallback(() => {
    const counts = {};
    bookings
      .filter(b => b.status !== 'cancelled')
      .forEach(b => {
        const list = b.services || (b.service ? [b.service] : []);
        list.forEach(s => { counts[s.name] = (counts[s.name] || 0) + 1; });
      });
    const entries = Object.entries(counts);
    if (!entries.length) return null;
    return entries.sort((a, b) => b[1] - a[1])[0][0];
  }, [bookings]);

  const getUpcoming = useCallback(() => {
    const now = new Date();
    return bookings
      .filter(b => {
        if (b.status === 'cancelled') return false;
        const d = new Date(b.date);
        d.setHours(Math.floor(b.timeSlot / 60), b.timeSlot % 60, 0, 0);
        return d >= now;
      })
      .sort((a, b) => {
        const da = new Date(a.date); da.setHours(Math.floor(a.timeSlot / 60), a.timeSlot % 60, 0, 0);
        const db = new Date(b.date); db.setHours(Math.floor(b.timeSlot / 60), b.timeSlot % 60, 0, 0);
        return da - db;
      })
      .slice(0, 10);
  }, [bookings]);

  const updateClient = useCallback(async (phone, updates) => {
    await svcUpdate(phone, updates);
    const digits = phone.replace(/\D/g, '');
    setBookings(prev => prev.map(b =>
      (b.client?.phone || '').replace(/\D/g, '') === digits
        ? { ...b, client: { ...b.client, ...updates } }
        : b
    ));
  }, []);

  const deleteClient = useCallback(async (phone) => {
    await svcDelete(phone);
    await reload();
  }, [reload]);

  return {
    bookings,
    loading,
    cancelBooking,
    updateBookingStatus,
    bulkUpdateStatus,
    updateBooking,
    editBookingServices,
    updateClient,
    deleteClient,
    error,
    reload,
    getTodayBookings,
    getMonthBookings,
    getMostBookedService,
    getUpcoming,
  };
}

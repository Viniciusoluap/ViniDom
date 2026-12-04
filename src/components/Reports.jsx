import { useMemo, useState } from 'react';
import { FileDown } from 'lucide-react';
import { formatPrice } from '../utils/dateFormatter';
import { MONTH_NAMES_PT } from '../utils/constants';
import { exportPdfReport } from '../utils/pdfReport';

import { inMonth, inYear, isBlock, isForecast, isRealized, isScheduled, isVisit, sumPrice } from '../utils/revenue';
// Cliente lançado só com o nome (sem WhatsApp) também conta: a chave cai para o nome.
const clientKey = (b) => {
  const phone = (b.client?.phone || '').replace(/\D/g, '');
  if (phone) return `p:${phone}`;
  const name = String(b.client?.name || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  return name ? `n:${name}` : '';
};

export default function Reports({ bookings }) {
  const today = new Date();
  const [filterMonth, setFilterMonth] = useState(today.getMonth());
  const [filterYear, setFilterYear]   = useState(today.getFullYear());

  const currentYear = today.getFullYear();
  const yearOptions = [currentYear, currentYear - 1, currentYear - 2, currentYear - 3];
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const real = useMemo(() => bookings.filter(b => !isBlock(b)), [bookings]);
  const active = useMemo(() => real.filter(isScheduled), [real]);

  const filteredActive = useMemo(() =>
    active.filter(b => (filterMonth === -1 ? inYear(b, filterYear) : inMonth(b, filterYear, filterMonth))),
    [active, filterYear, filterMonth]
  );

  // Clientes únicos (por WhatsApp; sem WhatsApp, pelo nome)
  const clientMap = useMemo(() => {
    const map = new Map();
    real.forEach((b) => {
      const phone = clientKey(b);
      if (!phone) return;
      const bDate = new Date(b.date);
      const existing = map.get(phone);
      if (!existing) {
        map.set(phone, {
          name:       b.client.name      || '',
          phone:      b.client.phone     || '',
          birthdate:  b.client?.birthdate || '',
          visits:     isVisit(b) ? 1 : 0,
          totalSpent: isVisit(b) ? (b.totalPrice || 0) : 0,
          lastVisit:  isVisit(b) ? bDate : null,
          lastDate:   bDate,
        });
      } else {
        if (bDate > existing.lastDate) {
          existing.name      = b.client.name      || existing.name;
          existing.birthdate = b.client?.birthdate || existing.birthdate;
          existing.lastDate  = bDate;
        }
        if (isVisit(b)) {
          existing.visits     += 1;
          existing.totalSpent += b.totalPrice || 0;
          if (!existing.lastVisit || bDate > existing.lastVisit) {
            existing.lastVisit = bDate;
          }
        }
      }
    });
    return map;
  }, [real]);

  const clients = useMemo(() => Array.from(clientMap.values()), [clientMap]);

  // General summary (filtered by selected month/year)
  // M1: receita realizada = Atendido; prevista = confirmados ainda sem baixa.
  const realizedList  = useMemo(() => filteredActive.filter(isRealized), [filteredActive]);
  const totalRevenue  = useMemo(() => sumPrice(realizedList), [realizedList]);
  const forecastRevenue = useMemo(() => sumPrice(filteredActive.filter(isForecast)), [filteredActive]);
  const ticketMedio   = realizedList.length ? totalRevenue / realizedList.length : 0;
  const uniqueClients = useMemo(() => {
    const phones = new Set(filteredActive.map(clientKey).filter(Boolean));
    return phones.size;
  }, [filteredActive]);

  // Revenue by last 6 months
  const revenueByMonth = useMemo(() => {
    const now   = new Date();
    const rows  = [];
    for (let i = 0; i < 6; i++) {
      const d     = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year  = d.getFullYear();
      const month = d.getMonth();
      const monthBookings = active.filter(b => inMonth(b, year, month));
      rows.push({
        label:    `${MONTH_NAMES_PT[month]} ${year}`,
        count:    monthBookings.length,
        revenue:  sumPrice(monthBookings.filter(isRealized)),
      });
    }
    return rows;
  }, [active]);

  // Top 5 services
  const topServices = useMemo(() => {
    const map = new Map();
    active.forEach(b => {
      const list = b.services || (b.service ? [b.service] : []);
      list.forEach(s => {
        const entry = map.get(s.name) || { name: s.name, count: 0, revenue: 0 };
        entry.count  += 1;
        entry.revenue += s.price || 0;
        map.set(s.name, entry);
      });
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 5);
  }, [active]);

  // Top 5 clients by visits
  const topClients = useMemo(() =>
    clients.slice().sort((a, b) => b.visits - a.visits).slice(0, 5),
    [clients]
  );

  const periodLabel = filterMonth === -1
    ? `Todos os meses de ${filterYear}`
    : `${MONTH_NAMES_PT[filterMonth]} ${filterYear}`;

  const exportPdf = async () => {
    setExporting(true);
    setExportError('');
    try {
      await exportPdfReport({
        title: 'Relatório — Vinicius Cavalcante Visagismo',
        subtitle: periodLabel,
        sections: [
          { heading: `Resumo geral — ${periodLabel}`, stats: [
            ['Total de agendamentos', filteredActive.length],
            ['Receita total', formatPrice(totalRevenue)],
            ['Ticket médio', formatPrice(ticketMedio)],
            ['Clientes únicos', uniqueClients],
          ] },
          { heading: 'Receita por mês — últimos 6 meses', table: {
            head: ['Mês / Ano', 'Agendamentos', 'Receita'],
            body: revenueByMonth.map(r => [r.label, r.count, formatPrice(r.revenue)]),
          } },
          { heading: 'Serviços mais populares — Top 5', table: {
            head: ['Serviço', 'Agendamentos', 'Receita'],
            body: topServices.map(s => [s.name, s.count, formatPrice(s.revenue)]),
          } },
          { heading: 'Clientes mais frequentes — Top 5', table: {
            head: ['Nome', 'WhatsApp', 'Visitas', 'Total gasto'],
            body: topClients.map(c => [c.name || '—', c.phone || '—', c.visits, formatPrice(c.totalSpent)]),
          } },
        ],
      }, `relatorio-${filterMonth === -1 ? filterYear : `${filterYear}-${String(filterMonth + 1).padStart(2, '0')}`}.pdf`);
    } catch (err) {
      setExportError(err.message || 'Não foi possível gerar o PDF.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-8 animate-fade-in">

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3 bg-white border border-brand-100 p-4">
        <span className="text-xs font-semibold text-brand-400 uppercase tracking-widest">Filtrar:</span>
        <select
          value={filterMonth}
          onChange={(e) => setFilterMonth(Number(e.target.value))}
          className="input-field py-1.5 text-sm w-auto"
        >
          <option value={-1}>Todos os meses</option>
          {MONTH_NAMES_PT.map((name, idx) => (
            <option key={idx} value={idx}>{name}</option>
          ))}
        </select>
        <select
          value={filterYear}
          onChange={(e) => setFilterYear(Number(e.target.value))}
          className="input-field py-1.5 text-sm w-auto"
        >
          {yearOptions.map(y => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={exportPdf}
          disabled={exporting}
          className="ml-auto flex items-center gap-2 btn-secondary py-1.5 text-sm disabled:opacity-50"
        >
          <FileDown size={14} />
          {exporting ? 'Gerando PDF...' : 'Baixar relatório (PDF)'}
        </button>
        {exportError && <p role="alert" className="w-full text-xs text-red-600">{exportError}</p>}
      </div>

      {/* 1. Resumo Geral */}
      <section>
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-4">
          Resumo Geral — {periodLabel}
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Total de Agendamentos" value={filteredActive.length} sub={periodLabel.toLowerCase()} />
          <StatCard label="Receita Realizada"     value={formatPrice(totalRevenue)} sub={`+ ${formatPrice(forecastRevenue)} previsto`} accent />
          <StatCard label="Ticket Médio"          value={formatPrice(ticketMedio)} sub="por atendimento" />
          <StatCard label="Clientes Únicos"       value={uniqueClients} sub={periodLabel.toLowerCase()} />
        </div>
      </section>

      {/* 2. Receita por Mês */}
      <section>
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-4">
          Receita por Mês — Últimos 6 meses
        </h2>
        <div className="bg-white border border-brand-100 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-brand-100 bg-warm-50">
                <th className="text-left px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Mês / Ano</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Agendamentos</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Receita</th>
              </tr>
            </thead>
            <tbody>
              {revenueByMonth.map((row, i) => (
                <tr key={row.label} className={`border-b border-brand-50 hover:bg-warm-50 transition-colors ${i % 2 !== 0 ? 'bg-warm-50/40' : ''}`}>
                  <td className="px-4 py-3 font-semibold text-brand-900">{row.label}</td>
                  <td className="px-4 py-3 text-right text-brand-500">{row.count}</td>
                  <td className="px-4 py-3 text-right font-bold text-brand-900">{formatPrice(row.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Serviços Mais Populares */}
      <section>
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-4">
          Serviços Mais Populares — Top 5
        </h2>
        {topServices.length === 0 ? (
          <EmptyState text="Nenhum serviço registrado." />
        ) : (
          <div className="bg-white border border-brand-100 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-brand-100 bg-warm-50">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Serviço</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Agendamentos</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Receita</th>
                </tr>
              </thead>
              <tbody>
                {topServices.map((s, i) => (
                  <tr key={s.name} className={`border-b border-brand-50 hover:bg-warm-50 transition-colors ${i % 2 !== 0 ? 'bg-warm-50/40' : ''}`}>
                    <td className="px-4 py-3 font-semibold text-brand-900">{s.name}</td>
                    <td className="px-4 py-3 text-right text-brand-500">{s.count}</td>
                    <td className="px-4 py-3 text-right font-bold text-brand-900">{formatPrice(s.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Clientes Mais Frequentes */}
      <section>
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-4">
          Clientes Mais Frequentes — Top 5
        </h2>
        {topClients.length === 0 ? (
          <EmptyState text="Nenhum cliente cadastrado." />
        ) : (
          <div className="bg-white border border-brand-100 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-brand-100 bg-warm-50">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Nome</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">WhatsApp</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Visitas</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Total Gasto</th>
                </tr>
              </thead>
              <tbody>
                {topClients.map((c, i) => (
                  <tr key={`${c.name}-${c.phone}`} className={`border-b border-brand-50 hover:bg-warm-50 transition-colors ${i % 2 !== 0 ? 'bg-warm-50/40' : ''}`}>
                    <td className="px-4 py-3 font-semibold text-brand-900">{c.name || '—'}</td>
                    <td className="px-4 py-3 text-brand-500">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-right font-bold text-brand-900">{c.visits}</td>
                    <td className="px-4 py-3 text-right font-semibold text-brand-900">{formatPrice(c.totalSpent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </div>
  );
}

function StatCard({ label, value, sub, accent }) {
  return (
    <div className="bg-white border border-brand-100 p-5">
      <p className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-3">{label}</p>
      <p className={`font-bold leading-tight ${accent ? 'text-gold-500' : 'text-brand-900'} ${String(value).length > 8 ? 'text-sm' : 'text-2xl'}`}>
        {value}
      </p>
      <p className="text-xs text-brand-300 mt-0.5">{sub}</p>
    </div>
  );
}

function EmptyState({ text }) {
  return (
    <div className="bg-white border border-brand-100 p-8 text-center text-brand-300 text-sm">
      {text}
    </div>
  );
}

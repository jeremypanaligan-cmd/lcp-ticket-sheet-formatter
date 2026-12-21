import { useMemo } from 'react';
import { formatAverage, formatInt, parseCount } from '../lib/format';
import type { TicketRow } from '../lib/types';

interface Stats {
  tickets: number;
  totalClients: number;
  average: number | null;
  min: number | null;
  max: number | null;
}

function computeStats(rows: TicketRow[]): Stats {
  let count = 0;
  let total = 0;
  let min: number | null = null;
  let max: number | null = null;
  for (const row of rows) {
    const value = parseCount(row.clientsAffected);
    if (value === null) continue;
    count += 1;
    total += value;
    min = min === null ? value : Math.min(min, value);
    max = max === null ? value : Math.max(max, value);
  }
  return {
    tickets: rows.length,
    totalClients: total,
    average: count > 0 ? total / count : null,
    min,
    max,
  };
}

function KpiCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="card p-3">
      <p className="text-[11px] leading-tight font-bold tracking-wide text-slate-400 uppercase">{label}</p>
      <p className={`mt-1 font-mono text-2xl leading-none font-extrabold ${accent ? 'text-amber-300' : 'text-slate-50'}`}>{value}</p>
    </div>
  );
}

export default function KpiBar({ rows }: { rows: TicketRow[] }) {
  const stats = useMemo(() => computeStats(rows), [rows]);
  return (
    <section aria-label="Summary statistics" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <KpiCard label="Total Tickets" value={formatInt(stats.tickets)} />
      <KpiCard label="Total Affected Clients" value={formatInt(stats.totalClients)} accent />
      <KpiCard label="Average per Ticket" value={stats.average === null ? '—' : formatAverage(stats.average)} />
      <KpiCard label="Min Affected" value={stats.min === null ? '—' : formatInt(stats.min)} />
      <KpiCard label="Max Affected" value={stats.max === null ? '—' : formatInt(stats.max)} />
    </section>
  );
}

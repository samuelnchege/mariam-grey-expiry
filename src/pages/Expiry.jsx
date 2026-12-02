import React, { useState } from 'react';
import { Search, FileDown, FileSpreadsheet, CalendarX } from 'lucide-react';
import { useQuery, call, MONTHS } from '../api.js';
import { Button, Card, Spinner, ErrorBanner, SuccessBanner, EmptyState, StatusBadge, SortHeader } from '../components/ui.jsx';

const QUICK = [['thisMonth', 'This month'], ['nextMonth', 'Next month'], ['within3', 'Within 3 months'], ['within6', 'Within 6 months'], ['expired', 'Already expired'], ['all', 'All batches']];

function describe(f) {
  if (f.kind === 'month') return `${MONTHS[f.month - 1]} ${f.year}`;
  return QUICK.find((q) => q[0] === f.kind)[1];
}

function FilterBar({ filter, setFilter, todayYear }) {
  const years = []; for (let y = todayYear - 3; y <= todayYear + 12; y++) years.push(y);
  if (filter.kind === 'month' && !years.includes(filter.year)) years.push(filter.year);
  const sel = filter.kind === 'month' ? filter : { year: todayYear, month: new Date().getMonth() + 1 };
  const setMonthYear = (patch) => setFilter({ kind: 'month', year: sel.year, month: sel.month, ...patch });
  const selCls = 'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600';
  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-medium text-slate-700" htmlFor="m">Month</label>
        <select id="m" className={`${selCls} ${filter.kind === 'month' ? 'border-brand-600' : ''}`} value={sel.month} onChange={(e) => setMonthYear({ month: Number(e.target.value) })}>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <label className="ml-2 text-sm font-medium text-slate-700" htmlFor="y">Year</label>
        <select id="y" className={`${selCls} ${filter.kind === 'month' ? 'border-brand-600' : ''}`} value={sel.year} onChange={(e) => setMonthYear({ year: Number(e.target.value) })}>
          {years.sort((a, b) => a - b).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick filters">
        {QUICK.map(([k, label]) => (
          <button key={k} onClick={() => setFilter({ kind: k })} aria-pressed={filter.kind === k}
            className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${filter.kind === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}</button>
        ))}
      </div>
    </div>
  );
}

function ExportButtons({ args, count, onDone, onError }) {
  const [busy, setBusy] = useState(null);
  const run = async (channel, name) => {
    setBusy(name); onError(null);
    try { const r = await call(channel, args); if (!r.canceled) onDone(r); } catch (e) { onError(e); }
    setBusy(null);
  };
  return (
    <div className="flex gap-2">
      <Button icon={FileDown} disabled={!count || busy} onClick={() => run('report.exportPdf', 'pdf')}>{busy === 'pdf' ? 'Saving…' : 'Export PDF'}</Button>
      <Button variant="secondary" icon={FileSpreadsheet} disabled={!count || busy} onClick={() => run('report.exportExcel', 'xlsx')}>{busy === 'xlsx' ? 'Saving…' : 'Export Excel'}</Button>
    </div>
  );
}

export default function Expiry({ mode, initialFilter, nav, status, dataVersion }) {
  const [y, m] = (status.today || '2026-01-01').split('-').map(Number);
  const [filter, setFilter] = useState(initialFilter || { kind: 'month', year: y, month: m });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ key: 'expiry', dir: 'asc' });
  const [msg, setMsg] = useState(null); const [err, setErr] = useState(null);
  const args = { filter, search: mode === 'calendar' ? search : '', sortKey: sort.key, sortDir: sort.dir };
  const { data, error } = useQuery('expiry.query', args, [dataVersion]);
  const onSort = (k) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' }));
  const rows = data ? data.rows : [];
  const shown = mode === 'reports' ? rows.slice(0, 10) : rows;
  const period = describe(filter);

  const exporter = <ExportButtons args={args} count={rows.length} onError={setErr} onDone={(r) => setMsg(`Saved ${r.count} batch${r.count === 1 ? '' : 'es'} to ${r.path}`)} />;
  return (
    <div className="mx-auto max-w-6xl">
      <FilterBar filter={filter} setFilter={(f) => { setFilter(f); setMsg(null); }} todayYear={y} />
      <ErrorBanner error={error || err} /><SuccessBanner>{msg}</SuccessBanner>
      {mode === 'reports' ? (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm text-slate-500">Reporting period: <strong className="text-slate-800">{period}</strong></div>
            <div className="mt-1 text-lg font-semibold">{data ? `${rows.length} batch${rows.length === 1 ? '' : 'es'} will be exported` : '…'}</div>
            <p className="mt-1 max-w-xl text-xs text-slate-500">Only the batches for this period are exported. The printable PDF includes a blank column for physical verification and remarks.</p>
          </div>
          {exporter}
        </Card>
      ) : (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] max-w-sm flex-1">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product or batch number…" aria-label="Search results" className="w-full rounded-md border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-brand-600" />
          </div>
          {exporter}
        </div>
      )}
      <Card>
        {!data ? <Spinner /> : rows.length === 0 ? (
          <EmptyState icon={CalendarX} title="No batches match this filter">{search ? 'Try clearing the search box.' : `No batches expire in this period (${period}).`}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr>
              <SortHeader label="Product" k="product" sort={sort} onSort={onSort} />
              <SortHeader label="Batch number" k="batchNumber" sort={sort} onSort={onSort} />
              <SortHeader label="Manufactured" k="manufacturing" sort={sort} onSort={onSort} />
              <SortHeader label="Expires" k="expiry" sort={sort} onSort={onSort} />
              <SortHeader label="Status" k="status" sort={sort} onSort={onSort} />
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.batchId} className={`border-b border-slate-100 ${mode === 'calendar' ? 'cursor-pointer hover:bg-brand-50/50' : ''}`} onClick={mode === 'calendar' ? () => nav({ page: 'products', productId: r.productId }) : undefined}>
                  <td className="px-3 py-2.5 font-medium">{r.productName}</td>
                  <td className="px-3 py-2.5">{r.batchNumber || <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-2.5 tabular-nums">{r.manufacturingDate}</td>
                  <td className="px-3 py-2.5 tabular-nums">{r.expiryDate}</td>
                  <td className="px-3 py-2.5"><StatusBadge status={r.status} label={r.statusLabel} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {data && <p className="mt-2 text-xs text-slate-500">{mode === 'reports' && rows.length > 10 ? `Preview of the first 10 of ${rows.length} batches. The export includes all ${rows.length}.` : `${rows.length} batch${rows.length === 1 ? '' : 'es'} · ${period}`}</p>}
    </div>
  );
}

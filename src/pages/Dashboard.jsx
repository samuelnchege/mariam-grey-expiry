import React from 'react';
import { Pill, Boxes, CalendarClock, CalendarPlus, AlertTriangle, Trash2, ArrowRight, Plus } from 'lucide-react';
import { useQuery } from '../api.js';
import { Button, Card, Spinner, ErrorBanner, StatusBadge, EmptyState } from '../components/ui.jsx';

function Stat({ icon: Icon, label, value, tone = 'text-slate-900', onClick, note }) {
  return (
    <button onClick={onClick} className="group rounded-lg border border-slate-200 bg-white p-4 text-left transition hover:border-brand-600 hover:shadow-sm">
      <div className="flex items-center justify-between text-slate-500"><span className="text-sm">{label}</span><Icon size={18} className="text-slate-400 group-hover:text-brand-600" aria-hidden="true" /></div>
      <div className={`mt-2 text-3xl font-semibold tabular-nums ${tone}`}>{value}</div>
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </button>
  );
}

export default function Dashboard({ nav, dataVersion }) {
  const { data, error, loading } = useQuery('dashboard.stats', {}, [dataVersion]);
  if (!data) return error ? <ErrorBanner error={error} /> : <Spinner />;
  const empty = data.totalProducts === 0;
  const go = (kind) => nav({ page: 'calendar', filter: { kind } });
  return (
    <div className="mx-auto max-w-6xl">
      <ErrorBanner error={error} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Button icon={Plus} onClick={() => nav({ page: 'products' })}>Add / import products</Button>
        <Button variant="secondary" icon={CalendarClock} onClick={() => go('thisMonth')}>Open Expiry Calendar</Button>
      </div>
      <div className="grid grid-cols-3 gap-4 xl:grid-cols-6 lg:grid-cols-3">
        <Stat icon={Pill} label="Registered products" value={data.totalProducts} onClick={() => nav({ page: 'products' })} />
        <Stat icon={Boxes} label="Active batches" value={data.activeBatches} onClick={() => go('all')} />
        <Stat icon={CalendarClock} label="Expiring this month" value={data.expiringThisMonth} tone={data.expiringThisMonth ? 'text-orange-700' : undefined} onClick={() => go('thisMonth')} />
        <Stat icon={CalendarPlus} label="Expiring next month" value={data.expiringNextMonth} onClick={() => go('nextMonth')} />
        <Stat icon={AlertTriangle} label="Approaching expiry" value={data.approaching} tone={data.approaching ? 'text-amber-700' : undefined} note="Approaching + Critical" onClick={() => go('within3')} />
        <Stat icon={Trash2} label="Expired, awaiting deletion" value={data.expiredAwaitingDeletion} tone={data.expiredAwaitingDeletion ? 'text-red-700' : undefined} onClick={() => go('expired')} />
      </div>
      {empty ? (
        <Card className="mt-6"><EmptyState icon={Pill} title="No products yet" action={<Button onClick={() => nav({ page: 'products' })}>Go to All Products</Button>}>Add your first product or import your QuickBooks item list to get started.</EmptyState></Card>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="border-b border-slate-200 px-4 py-3 font-semibold">Recently registered batches</div>
            {data.recentBatches.length === 0 ? <p className="p-4 text-sm text-slate-500">No batches registered yet.</p> : (
              <ul className="divide-y divide-slate-100">
                {data.recentBatches.map((b) => (
                  <li key={b.batchId}><button className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => nav({ page: 'products', productId: b.productId })}>
                    <span className="min-w-0"><span className="block truncate font-medium">{b.productName}</span><span className="text-xs text-slate-500">Batch {b.batchNumber || '—'} · expires {b.expiryDate}</span></span>
                    <StatusBadge status={b.status} label={b.statusLabel} />
                  </button></li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <div className="border-b border-slate-200 px-4 py-3 font-semibold">Recently registered products</div>
            <ul className="divide-y divide-slate-100">
              {data.recentProducts.map((p) => (
                <li key={p.productId}><button className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => nav({ page: 'products', productId: p.productId })}>
                  <span className="truncate font-medium">{p.productName}</span><ArrowRight size={15} className="text-slate-400" aria-hidden="true" />
                </button></li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}

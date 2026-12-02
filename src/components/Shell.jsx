import React from 'react';
import { LayoutDashboard, Pill, CalendarDays, FileText, DatabaseBackup, Settings as Cog, Cross, ShieldCheck, ShieldAlert, WifiOff } from 'lucide-react';
import { fmtLagos } from '../api.js';

export const NAV = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['products', 'All Products', Pill],
  ['calendar', 'Expiry Calendar', CalendarDays],
  ['reports', 'Expiry Reports', FileText],
  ['backup', 'Database & Backup', DatabaseBackup],
  ['settings', 'Settings', Cog]
];

function TimeChip({ status }) {
  let Icon = ShieldCheck, text = 'Time verified', cls = 'border-green-200 bg-green-50 text-green-800';
  if (status && !status.cleanupAllowed) { Icon = ShieldAlert; text = 'Time check pending \u2013 auto-deletion paused'; cls = 'border-amber-300 bg-amber-50 text-amber-900'; }
  else if (status && status.offline) { Icon = WifiOff; text = 'Offline \u2013 trusted clock running'; cls = 'border-slate-300 bg-slate-50 text-slate-700'; }
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${cls}`}><Icon size={14} aria-hidden="true" />{text}</span>;
}

export function Shell({ page, onNav, nowMs, status, children }) {
  const title = NAV.find((n) => n[0] === page)?.[1] || 'All Products';
  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-50">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <span className="rounded-md bg-brand-600 p-1.5 text-white"><Cross size={18} strokeWidth={3} aria-hidden="true" /></span>
          <div className="leading-tight"><div className="font-semibold text-slate-900">Mariam Grey</div><div className="text-xs text-slate-500">Pharmacy</div></div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3" aria-label="Main">
          {NAV.map(([key, label, Icon]) => (
            <button key={key} onClick={() => onNav({ page: key })} aria-current={page === key ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors ${page === key ? 'bg-white text-brand-800 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Icon size={18} className={page === key ? 'text-brand-600' : 'text-slate-400'} aria-hidden="true" />{label}
            </button>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-7 py-3.5">
          <div>
            <div className="text-xs text-slate-500">Mariam Grey Expiry Dashboard</div>
            <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
          </div>
          <div className="flex items-center gap-3 text-right">
            <div><div className="text-sm font-medium tabular-nums text-slate-800">{nowMs ? fmtLagos(nowMs) : '—'}</div><div className="text-xs text-slate-500">Lagos time (trusted)</div></div>
            <TimeChip status={status} />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-auto bg-white px-7 py-6">{children}</main>
      </div>
    </div>
  );
}

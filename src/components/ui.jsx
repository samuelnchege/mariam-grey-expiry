import React, { useEffect, useRef } from 'react';
import { X, Loader2, AlertCircle, CheckCircle2, Calendar } from 'lucide-react';

const BTN = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-slate-300',
  ghost: 'text-brand-700 hover:bg-brand-50 disabled:text-slate-400'
};
export function Button({ variant = 'primary', icon: Icon, children, className = '', ...p }) {
  return (
    <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors ${BTN[variant]} ${className}`}>
      {Icon && <Icon size={16} aria-hidden="true" />}{children}
    </button>
  );
}

const STATUS = {
  good: ['bg-green-50 text-green-800 border-green-200', 'bg-green-600'],
  monitor: ['bg-yellow-50 text-yellow-800 border-yellow-200', 'bg-yellow-500'],
  approaching: ['bg-amber-100 text-amber-900 border-amber-300', 'bg-amber-500'],
  critical: ['bg-orange-100 text-orange-900 border-orange-300', 'bg-orange-600'],
  expired: ['bg-red-100 text-red-800 border-red-300', 'bg-red-600']
};
/** Colour AND text label, never colour alone. */
export function StatusBadge({ status, label }) {
  const [cls, dot] = STATUS[status] || STATUS.good;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />{label}
    </span>
  );
}

export function Modal({ title, onClose, children, wide = false, footer }) {
  const ref = useRef(null);
  // Keep the latest onClose in a ref so the effect below runs ONCE (on open). Parents re-render every
  // second (the header clock), which used to re-run the effect and steal focus from the text box.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    const root = ref.current;
    const first = root && (root.querySelector('[data-modal-body] input, [data-modal-body] select, [data-modal-body] button') || root.querySelector('button'));
    if (first) first.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div ref={ref} className={`flex max-h-[90vh] w-full flex-col rounded-lg bg-white shadow-xl ${wide ? 'max-w-3xl' : 'max-w-md'}`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={() => closeRef.current()} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close"><X size={18} /></button>
        </div>
        <div data-modal-body className="overflow-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, error, hint, children }) {
  return (
    <label className="mb-3.5 block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 flex items-center gap-1 text-xs text-red-700"><AlertCircle size={13} />{error}</span>}
    </label>
  );
}
export const inputCls = (err) => `w-full rounded-md border px-3 py-2 text-sm focus:border-brand-600 ${err ? 'border-red-400 bg-red-50' : 'border-slate-300 bg-white'}`;
export function TextInput({ error, ...p }) { return <input {...p} className={inputCls(error)} />; }

/** DD/MM/YYYY text input (type the date) with a calendar button at the right end (pick the date). */
export function DateInput({ value, onChange, error }) {
  const nativeRef = useRef(null);
  const mask = (raw) => {
    const d = raw.replace(/\D/g, '').slice(0, 8);
    return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  };
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value || '');
  const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : '';           // what the calendar should highlight
  const open = () => {
    const el = nativeRef.current;
    if (!el) return;
    try { el.showPicker(); } catch { el.focus(); el.click(); }
  };
  return (
    <div className="relative">
      <input value={value} inputMode="numeric" placeholder="DD/MM/YYYY" maxLength={10} className={`${inputCls(error)} pr-11`} onChange={(e) => onChange(mask(e.target.value))} />
      <button type="button" onClick={open} aria-label="Pick the date from a calendar" title="Pick from calendar"
        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700">
        <Calendar size={18} aria-hidden="true" />
      </button>
      {/* Hidden native date control: supplies the calendar pop-up; its value is always YYYY-MM-DD */}
      <input ref={nativeRef} type="date" tabIndex={-1} aria-hidden="true" min="1900-01-01" max="2200-12-31" value={iso}
        onChange={(e) => { const v = e.target.value; if (v) onChange(`${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`); }}
        className="pointer-events-none absolute right-0 top-full h-0 w-0 opacity-0" />
    </div>
  );
}

export const Spinner = ({ label = 'Loading…' }) => (
  <div className="flex items-center gap-2 p-6 text-slate-500"><Loader2 className="animate-spin" size={18} />{label}</div>
);
export const ErrorBanner = ({ error }) => error ? (
  <div className="mb-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error.message || String(error)}</div>
) : null;
export const SuccessBanner = ({ children }) => children ? (
  <div className="mb-4 flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-900"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{children}</div>
) : null;

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {Icon && <div className="mb-3 rounded-full bg-brand-50 p-3 text-brand-600"><Icon size={26} /></div>}
      <p className="font-medium text-slate-800">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-slate-500">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({ title, children, confirmLabel, danger, busy, onConfirm, onCancel }) {
  return (
    <Modal title={title} onClose={onCancel} footer={<>
      <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
    </>}>
      <div className="text-sm text-slate-700">{children}</div>
    </Modal>
  );
}

export function SortHeader({ label, k, sort, onSort, className = '' }) {
  const active = sort.key === k;
  return (
    <th className={`px-3 py-2.5 text-left font-medium ${className}`} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => onSort(k)}>
        {label}<span className="text-xs text-slate-400" aria-hidden="true">{active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
      </button>
    </th>
  );
}
export const Card = ({ children, className = '' }) => <div className={`rounded-lg border border-slate-200 bg-white ${className}`}>{children}</div>;

import React, { useEffect, useState } from 'react';
import { RefreshCw, Lock, Upload, Trash2 } from 'lucide-react';
import { useQuery, call, fmtLagos, fmtBytes } from '../api.js';
import { Button, Card, Spinner, ErrorBanner, SuccessBanner, Field, TextInput } from '../components/ui.jsx';

const PAUSE = {
  resume: 'The computer went to sleep or was resumed.',
  'clock-change-or-sleep': 'A change to the computer clock (or a sleep) was detected.',
  'rollback-suspected': 'The internet time is earlier than a previously verified time.',
  restore: 'A backup was restored.',
  'no-trusted-time': 'Trusted time has not been established.'
};
const Row = ({ k, children }) => <div className="flex justify-between gap-4 border-b border-slate-100 py-2 text-sm last:border-0"><span className="text-slate-500">{k}</span><span className="text-right font-medium">{children}</span></div>;

export default function Settings({ dataVersion, onChanged, onStatus }) {
  const { data, error, reload } = useQuery('settings.get', {}, [dataVersion]);
  const [f, setF] = useState(null); const [err, setErr] = useState(null); const [msg, setMsg] = useState(null); const [tmsg, setTmsg] = useState(null); const [busy, setBusy] = useState(false);
  const [logo, setLogo] = useState(null);
  useEffect(() => { if (data && !f) { setF({ ...data.settings }); setLogo(data.logoDataUrl || null); } }, [data, f]);
  if (!data || !f) return error ? <ErrorBanner error={error} /> : <Spinner />;
  const { time, database } = data;
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const num = (v) => (String(v).trim() === '' ? NaN : Number(v));
  const save = async () => {
    setErr(null); setMsg(null);
    try {
      await call('settings.save', { criticalDays: num(f.criticalDays), approachingMonths: num(f.approachingMonths), monitorMonths: num(f.monitorMonths), pharmacyName: f.pharmacyName, reportBranding: logo ? f.reportBranding : 'name' });
      setMsg('Settings saved. Expiry statuses have been updated.'); onChanged(); reload();
    } catch (e) { setErr(e); }
  };
  const pickLogo = async () => {
    setErr(null); setMsg(null);
    try { const r = await call('settings.pickLogo'); if (!r.canceled) { setLogo(r.logoDataUrl); setMsg('Logo uploaded. Choose how it should appear below, then click Save settings.'); } }
    catch (e) { setErr(e); }
  };
  const removeLogo = async () => {
    setErr(null); setMsg(null);
    try { await call('settings.clearLogo'); setLogo(null); setF((s) => ({ ...s, reportBranding: 'name' })); setMsg('Logo removed. Reports will show the name only.'); }
    catch (e) { setErr(e); }
  };
  const branding = logo ? f.reportBranding : 'name';
  const verify = async () => {
    setBusy(true); setTmsg(null);
    try { const r = await call('time.reverify'); onStatus(r.status); setTmsg(r.ok ? 'Date and time verified with the internet.' : 'Could not reach the time service. The application keeps working with its trusted clock; automatic deletion stays paused until verification succeeds.'); reload(); }
    catch (e) { setTmsg(e.message); }
    setBusy(false);
  };
  const fe = (k) => err?.fields?.[k];
  return (
    <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-2">
      <Card className="p-5">
        <h2 className="mb-3 font-semibold">Expiry warning thresholds</h2>
        <ErrorBanner error={err && !err.fields ? err : null} /><SuccessBanner>{msg}</SuccessBanner>
        <Field label="Critical when this many days or fewer remain" error={fe('criticalDays')}><TextInput inputMode="numeric" value={f.criticalDays} onChange={set('criticalDays')} error={!!fe('criticalDays')} /></Field>
        <Field label="Approaching Expiry: up to this many months" error={fe('approachingMonths')}><TextInput inputMode="numeric" value={f.approachingMonths} onChange={set('approachingMonths')} error={!!fe('approachingMonths')} /></Field>
        <Field label="Monitor: up to this many months (longer is Good)" error={fe('monitorMonths')}><TextInput inputMode="numeric" value={f.monitorMonths} onChange={set('monitorMonths')} error={!!fe('monitorMonths')} /></Field>
        <Field label="Pharmacy name on reports" error={fe('pharmacyName')}><TextInput value={f.pharmacyName} onChange={set('pharmacyName')} error={!!fe('pharmacyName')} /></Field>
        <div className="mb-4 rounded-md border border-slate-200 p-3.5">
          <div className="mb-2 text-sm font-medium text-slate-700">Report heading (PDF and Excel)</div>
          <div className="mb-3 flex items-center gap-3">
            {logo
              ? <img src={logo} alt="Report logo preview" className="max-h-16 max-w-[200px] rounded border border-slate-200 bg-white object-contain p-1" />
              : <div className="flex h-16 w-32 items-center justify-center rounded border border-dashed border-slate-300 text-xs text-slate-400">No logo yet</div>}
            <div className="flex flex-col items-start gap-1.5">
              <Button variant="secondary" icon={Upload} onClick={pickLogo}>{logo ? 'Replace logo\u2026' : 'Upload logo\u2026'}</Button>
              {logo && <Button variant="ghost" icon={Trash2} onClick={removeLogo} className="!text-red-700 hover:!bg-red-50">Remove logo</Button>}
            </div>
          </div>
          <p className="mb-2 text-xs text-slate-500">PNG or JPG, up to 2 MB. A wide logo on a transparent or white background looks best.</p>
          <fieldset>
            <legend className="mb-1 text-sm text-slate-700">Show on reports</legend>
            {[['name', 'Name only'], ['logo', 'Logo only'], ['both', 'Name and logo']].map(([k, label]) => (
              <label key={k} className={`mr-4 inline-flex items-center gap-1.5 text-sm ${k !== 'name' && !logo ? 'text-slate-400' : ''}`}>
                <input type="radio" name="branding" checked={branding === k} disabled={k !== 'name' && !logo} onChange={() => setF((s) => ({ ...s, reportBranding: k }))} />{label}
              </label>
            ))}
            {fe('reportBranding') && <span className="mt-1 block text-xs text-red-700">{fe('reportBranding')}</span>}
          </fieldset>
        </div>
        <Button onClick={save}>Save settings</Button>
      </Card>
      <div className="space-y-5">
        <Card className="p-5">
          <h2 className="mb-2 font-semibold">Date and time</h2>
          <Row k="Trusted date and time">{fmtLagos(time.utcMs)} (Lagos)</Row>
          <Row k="Status">{time.cleanupAllowed ? 'Verified' : 'Verification needed'}{time.offline ? ' \u00b7 offline' : ''}</Row>
          <Row k="Last internet verification">{time.lastVerifiedUtc ? fmtLagos(Date.parse(time.lastVerifiedUtc)) : '—'}</Row>
          {!time.cleanupAllowed && <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">Automatic deletion is paused. {PAUSE[time.pauseReason] || ''} It resumes after the next successful internet time check.</p>}
          {tmsg && <p className="mt-2 text-xs text-slate-700">{tmsg}</p>}
          <Button className="mt-3" variant="secondary" icon={RefreshCw} onClick={verify} disabled={busy}>Verify time now</Button>
          <p className="mt-3 text-xs text-slate-500">The application keeps its own clock after startup, so changing the Windows date does not affect expiry results. This cannot stop someone with full administrator control of the computer, so keep regular backups.</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-2 flex items-center gap-2 font-semibold">Automatic deletion <Lock size={14} className="text-slate-400" aria-label="Fixed policy" /></h2>
          <p className="text-sm text-slate-600">{data.policy}</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-2 font-semibold">Database</h2>
          <Row k="Products">{database.products}</Row><Row k="Batches">{database.batches}</Row><Row k="Size">{fmtBytes(database.sizeBytes)}</Row>
          <Row k="Last backup">{database.lastBackupUtc ? fmtLagos(Date.parse(database.lastBackupUtc)) : 'No backup made yet'}</Row>
        </Card>
      </div>
    </div>
  );
}

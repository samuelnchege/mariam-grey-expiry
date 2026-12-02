import React, { useState } from 'react';
import { DatabaseBackup, Download, Upload, TriangleAlert } from 'lucide-react';
import { call, fmtLagos } from '../api.js';
import { Button, Card, ErrorBanner, SuccessBanner, Modal } from '../components/ui.jsx';

export default function Backup({ onChanged }) {
  const [msg, setMsg] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); const [ack, setAck] = useState(false);

  const backup = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try { const r = await call('backup.create'); if (!r.canceled) setMsg(`Backup saved and verified: ${r.products} products, ${r.batches} batches.\n${r.path}`); onChanged(); }
    catch (e) { setErr(e); }
    setBusy(false);
  };
  const pick = async () => {
    setErr(null); setMsg(null);
    try { const r = await call('backup.pickRestore'); if (!r.canceled) { setPending(r); setAck(false); } } catch (e) { setErr(e); }
  };
  const restore = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await call('backup.restore', { confirm: true });
      setPending(null); onChanged();
      setMsg(`Backup restored: ${r.products} products, ${r.batches} batches. A safety copy of your previous data was saved to:\n${r.safetyCopy}`);
    } catch (e) { setErr(e); setPending(null); }
    setBusy(false);
  };
  const verified = pending && Number(pending.lastVerifiedUtc) ? fmtLagos(Number(pending.lastVerifiedUtc)) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <ErrorBanner error={err} />
      {msg && <SuccessBanner><span className="whitespace-pre-line break-all">{msg}</span></SuccessBanner>}
      <Card className="p-5">
        <div className="flex items-start gap-4">
          <span className="rounded-lg bg-brand-50 p-2.5 text-brand-600"><Download size={22} aria-hidden="true" /></span>
          <div className="flex-1">
            <h2 className="font-semibold">Back up the database</h2>
            <p className="mt-1 text-sm text-slate-600">Saves a complete copy of all products, batches and settings to a file you choose (for example a USB drive). The copy is checked before success is reported. Backups are manual: nothing is saved automatically.</p>
            <Button className="mt-3" icon={DatabaseBackup} onClick={backup} disabled={busy}>Backup Database</Button>
          </div>
        </div>
      </Card>
      <Card className="p-5">
        <div className="flex items-start gap-4">
          <span className="rounded-lg bg-amber-50 p-2.5 text-amber-700"><Upload size={22} aria-hidden="true" /></span>
          <div className="flex-1">
            <h2 className="font-semibold">Restore from a backup</h2>
            <p className="mt-1 text-sm text-slate-600">Replaces <strong>all</strong> current data with the contents of a backup file (nothing is merged). Use this to move to another computer. A safety copy of the current data is kept first.</p>
            <p className="mt-1 text-xs text-slate-500">After a restore, automatic deletion stays paused until the date and time have been verified again.</p>
            <Button variant="secondary" className="mt-3" icon={Upload} onClick={pick} disabled={busy}>Restore Database…</Button>
          </div>
        </div>
      </Card>
      {pending && (
        <Modal title="Replace current data?" onClose={() => setPending(null)} footer={<>
          <Button variant="secondary" onClick={() => setPending(null)}>Cancel</Button>
          <Button variant="danger" disabled={!ack || busy} onClick={restore}>Replace my data</Button>
        </>}>
          <div className="mb-3 flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><TriangleAlert size={18} className="mt-0.5 shrink-0" />This will replace everything currently in the application with the backup below. Products or batches added since the backup was made will be removed (a safety copy is kept).</div>
          <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-slate-500">File</dt><dd className="break-all">{pending.fileName}</dd>
            <dt className="text-slate-500">Products</dt><dd>{pending.products}</dd>
            <dt className="text-slate-500">Batches</dt><dd>{pending.batches}</dd>
            {verified && <><dt className="text-slate-500">Last time check</dt><dd>{verified}</dd></>}
          </dl>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />I understand that my current data will be replaced.</label>
        </Modal>
      )}
    </div>
  );
}

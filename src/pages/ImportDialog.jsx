import React, { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { call } from '../api.js';
import { Button, Modal, ErrorBanner, SuccessBanner, Spinner } from '../components/ui.jsx';

const LABEL = { new: 'Will be imported', empty: 'Empty name \u2013 skipped', invalid: 'Invalid name \u2013 skipped', 'duplicate-in-file': 'Duplicate in file \u2013 skipped', exists: 'Already registered \u2013 skipped', excluded: 'Excluded by you' };
const TONE = { new: 'text-green-800', excluded: 'text-slate-500' };
const MAX_SHOWN = 1000;

export default function ImportDialog({ onClose }) {
  const [stage, setStage] = useState('start');   // start | map | done
  const [file, setFile] = useState(null);
  const [column, setColumn] = useState(0);
  const [excluded, setExcluded] = useState([]);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const choose = async () => {
    setError(null); setBusy(true);
    try {
      const r = await call('import.open');
      if (!r.canceled) { setFile(r); setColumn(r.suggestedColumn); setExcluded([]); setStage('map'); }
    } catch (e) { setError(e); }
    setBusy(false);
  };
  useEffect(() => {
    if (stage !== 'map') return;
    let live = true;
    call('import.preview', { token: file.token, column, excluded }).then((p) => live && setPreview(p), (e) => live && setError(e));
    return () => { live = false; };
  }, [stage, file, column, excluded]);

  const toggle = (row) => setExcluded((x) => (x.includes(row) ? x.filter((r) => r !== row) : [...x, row]));
  const commit = async () => {
    setBusy(true); setError(null);
    try { setResult(await call('import.commit', { token: file.token, column, excluded })); setStage('done'); }
    catch (e) { setError(e); }
    setBusy(false);
  };

  if (stage === 'start') return (
    <Modal title="Import products from QuickBooks" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <ErrorBanner error={error} />
      <ol className="mb-4 list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
        <li>In QuickBooks, export your <strong>Item List</strong> to Excel or CSV.</li>
        <li>Choose the exported file here (.xlsx or .csv).</li>
        <li>Pick the column with the product names, review the preview, then confirm.</li>
      </ol>
      <p className="mb-4 text-xs text-slate-500">Only product names are imported. No batches are created, and QuickBooks is never changed.</p>
      <Button icon={FileSpreadsheet} onClick={choose} disabled={busy}>Choose file…</Button>
    </Modal>
  );

  if (stage === 'done') return (
    <Modal title="Import finished" onClose={onClose} wide footer={<Button onClick={onClose}>Done</Button>}>
      <SuccessBanner><strong>{result.imported}</strong> product{result.imported === 1 ? '' : 's'} imported.</SuccessBanner>
      <ul className="mb-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <li>Skipped (empty): <strong>{result.empty}</strong></li><li>Skipped (invalid name): <strong>{result.invalid}</strong></li>
        <li>Duplicates in the file: <strong>{result.duplicateInFile}</strong></li><li>Already registered: <strong>{result.alreadyExist}</strong></li>
        <li>Excluded by you: <strong>{result.excluded}</strong></li>
      </ul>
      {result.skipped.length > 0 && (
        <details className="text-sm"><summary className="cursor-pointer text-brand-700">Show skipped rows</summary>
          <ul className="mt-2 max-h-56 overflow-auto rounded border border-slate-200 p-2 text-xs">
            {result.skipped.map((s) => <li key={s.rowNumber} className="py-0.5">Row {s.rowNumber}: {s.name || '(empty)'} \u2013 {LABEL[s.status]}</li>)}
          </ul>
        </details>
      )}
    </Modal>
  );

  const items = preview ? preview.items : [];
  return (
    <Modal title="Review import" onClose={onClose} wide footer={<>
      <Button variant="secondary" onClick={() => { setStage('start'); setPreview(null); }}>Choose another file</Button>
      <Button onClick={commit} disabled={busy || !preview || preview.summary.toImport === 0}>Import {preview ? preview.summary.toImport : ''} product{preview && preview.summary.toImport === 1 ? '' : 's'}</Button>
    </>}>
      <ErrorBanner error={error} />
      <p className="mb-3 text-sm text-slate-600">File: <strong>{file.fileName}</strong> \u00b7 {file.rowCount} rows</p>
      <label className="mb-3 block text-sm"><span className="mb-1 block font-medium">Which column contains the product names?</span>
        <select value={column} onChange={(e) => { setColumn(Number(e.target.value)); setExcluded([]); }} className="w-full max-w-sm rounded-md border border-slate-300 px-3 py-2">
          {file.headers.map((h, i) => <option key={i} value={i}>{h}{file.sample[0] ? ` \u2014 e.g. ${file.sample[0][i] || ''}` : ''}</option>)}
        </select>
      </label>
      {!preview ? <Spinner /> : (
        <>
          <p className="mb-2 text-sm text-slate-700">
            <strong className="text-green-800">{preview.summary.toImport}</strong> will be imported \u00b7 {preview.summary.alreadyExist} already registered \u00b7 {preview.summary.duplicateInFile} duplicates in file \u00b7 {preview.summary.empty + preview.summary.invalid} empty/invalid \u00b7 {preview.summary.excluded} excluded
          </p>
          <div className="max-h-72 overflow-auto rounded-md border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-slate-600"><tr><th className="w-10 px-3 py-2 text-left font-medium">Use</th><th className="px-3 py-2 text-left font-medium">Row</th><th className="px-3 py-2 text-left font-medium">Product name</th><th className="px-3 py-2 text-left font-medium">Result</th></tr></thead>
              <tbody>
                {items.slice(0, MAX_SHOWN).map((i) => {
                  const canToggle = i.status === 'new' || i.status === 'excluded';
                  return (
                    <tr key={i.rowNumber} className="border-t border-slate-100">
                      <td className="px-3 py-1.5"><input type="checkbox" checked={i.status !== 'excluded' && canToggle} disabled={!canToggle} onChange={() => toggle(i.rowNumber)} aria-label={`Include row ${i.rowNumber}`} /></td>
                      <td className="px-3 py-1.5 tabular-nums text-slate-500">{i.rowNumber}</td>
                      <td className="px-3 py-1.5">{i.name || <span className="text-slate-400">(empty)</span>}</td>
                      <td className={`px-3 py-1.5 ${TONE[i.status] || 'text-amber-800'}`}>{LABEL[i.status]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {items.length > MAX_SHOWN && <p className="mt-1 text-xs text-slate-500">Showing the first {MAX_SHOWN} of {items.length} rows. All rows are included in the import.</p>}
        </>
      )}
    </Modal>
  );
}

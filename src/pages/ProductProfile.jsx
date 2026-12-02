import React, { useState } from 'react';
import { ArrowLeft, Plus, Pencil, Trash2, Boxes } from 'lucide-react';
import { useQuery, call } from '../api.js';
import { Button, Card, Spinner, ErrorBanner, EmptyState, Modal, Field, TextInput, DateInput, StatusBadge, ConfirmDialog } from '../components/ui.jsx';

function BatchForm({ productId, batch, onClose, onSaved }) {
  const [f, setF] = useState({ batchNumber: batch?.batchNumber || '', manufacturingDate: batch?.manufacturingDate || '', expiryDate: batch?.expiryDate || '' });
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async (e) => {
    e && e.preventDefault(); setBusy(true); setErr(null);
    try { await call(batch ? 'batches.update' : 'batches.add', batch ? { batchId: batch.batchId, ...f } : { productId, ...f }); onSaved(); }
    catch (x) { setErr(x); setBusy(false); }
  };
  const fe = (k) => err?.fields?.[k];
  return (
    <Modal title={batch ? 'Edit batch' : 'Add batch'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>Save batch</Button></>}>
      <form onSubmit={save}>
        {err && !err.fields && <ErrorBanner error={err} />}
        <Field label="Batch number (optional)" error={fe('batchNumber')}><TextInput value={f.batchNumber} onChange={(e) => set('batchNumber')(e.target.value)} error={!!fe('batchNumber')} placeholder="From the manufacturer's label" /></Field>
        <Field label="Manufacturing date" error={fe('manufacturingDate')}><DateInput value={f.manufacturingDate} onChange={set('manufacturingDate')} error={!!fe('manufacturingDate')} /></Field>
        <Field label="Expiry date" error={fe('expiryDate')}><DateInput value={f.expiryDate} onChange={set('expiryDate')} error={!!fe('expiryDate')} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function RenameProduct({ product, onClose, onSaved }) {
  const [name, setName] = useState(product.productName); const [err, setErr] = useState(null);
  const save = async (e) => { e && e.preventDefault(); try { await call('products.update', { productId: product.productId, productName: name }); onSaved(); } catch (x) { setErr(x); } };
  return (
    <Modal title="Edit product name" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <form onSubmit={save}><Field label="Product name" error={err && (err.fields?.productName || err.message)}><TextInput value={name} onChange={(e) => setName(e.target.value)} error={!!err} /></Field></form>
    </Modal>
  );
}

export default function ProductProfile({ productId, onBack, onChanged, dataVersion }) {
  const { data, error, reload } = useQuery('products.get', { productId }, [dataVersion]);
  const [form, setForm] = useState(null);      // null | 'new' | batch
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(null); // { kind:'batch'|'product', batch }
  const [actionErr, setActionErr] = useState(null);
  const refresh = () => { reload(); onChanged(); };

  const doDelete = async () => {
    try {
      if (confirm.kind === 'batch') await call('batches.delete', { batchId: confirm.batch.batchId });
      else { await call('products.delete', { productId }); onChanged(); onBack(); return; }
      setConfirm(null); refresh();
    } catch (x) { setActionErr(x); setConfirm(null); }
  };
  if (!data) return error ? <><Button variant="secondary" icon={ArrowLeft} onClick={onBack}>Back</Button><div className="mt-4"><ErrorBanner error={error} /></div></> : <Spinner />;
  return (
    <div className="mx-auto max-w-5xl">
      <Button variant="ghost" icon={ArrowLeft} onClick={onBack} className="-ml-2 mb-3">All products</Button>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">{data.productName}</h2>
          <p className="mt-1 text-sm text-slate-500">{data.batches.length} batch{data.batches.length === 1 ? '' : 'es'} registered</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={Pencil} onClick={() => setRenaming(true)}>Edit name</Button>
          {data.batches.length === 0 && <Button variant="secondary" icon={Trash2} onClick={() => setConfirm({ kind: 'product' })}>Delete product</Button>}
          <Button icon={Plus} onClick={() => setForm('new')}>Add batch</Button>
        </div>
      </div>
      <ErrorBanner error={actionErr} />
      <Card>
        {data.batches.length === 0 ? (
          <EmptyState icon={Boxes} title="No batches yet" action={<Button icon={Plus} onClick={() => setForm('new')}>Add the first batch</Button>}>Register each batch with its manufacturing and expiry dates.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr>
              {['Batch number', 'Manufactured', 'Expires', 'Status', 'Time remaining', ''].map((h) => <th key={h} className="px-4 py-2.5 text-left font-medium">{h}</th>)}
            </tr></thead>
            <tbody>
              {data.batches.map((b) => (
                <tr key={b.batchId} className="border-b border-slate-100">
                  <td className="px-4 py-2.5 font-medium">{b.batchNumber || <span className="text-slate-400">No batch number</span>}</td>
                  <td className="px-4 py-2.5 tabular-nums">{b.manufacturingDate}</td>
                  <td className="px-4 py-2.5 tabular-nums">{b.expiryDate}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={b.status} label={b.statusLabel} /></td>
                  <td className="px-4 py-2.5 text-slate-600">{b.remaining}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button variant="ghost" icon={Pencil} onClick={() => setForm(b)} aria-label={`Edit batch ${b.batchNumber}`}>Edit</Button>
                    <Button variant="ghost" icon={Trash2} onClick={() => setConfirm({ kind: 'batch', batch: b })} aria-label={`Delete batch ${b.batchNumber}`} className="!text-red-700 hover:!bg-red-50">Delete</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Expired batches are removed automatically one calendar month after their expiry date.</p>
      {form && <BatchForm productId={productId} batch={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); refresh(); }} />}
      {renaming && <RenameProduct product={data} onClose={() => setRenaming(false)} onSaved={() => { setRenaming(false); refresh(); }} />}
      {confirm && (
        <ConfirmDialog danger title={confirm.kind === 'batch' ? 'Delete this batch?' : 'Delete this product?'} confirmLabel="Delete" onConfirm={doDelete} onCancel={() => setConfirm(null)}>
          {confirm.kind === 'batch'
            ? <>Batch <strong>{confirm.batch.batchNumber || '(no number)'}</strong> (expires {confirm.batch.expiryDate}) will be permanently deleted. Other batches of this product are not affected.</>
            : <><strong>{data.productName}</strong> has no batches and will be permanently removed.</>}
        </ConfirmDialog>
      )}
    </div>
  );
}

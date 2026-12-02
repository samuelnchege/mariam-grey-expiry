import React, { useState } from 'react';
import { Search, Plus, Upload, Pill, ChevronRight } from 'lucide-react';
import { useQuery, call, dmy } from '../api.js';
import { Button, Card, Spinner, ErrorBanner, EmptyState, Modal, Field, TextInput } from '../components/ui.jsx';
import ProductProfile from './ProductProfile.jsx';
import ImportDialog from './ImportDialog.jsx';

function AddProduct({ onClose, onSaved }) {
  const [name, setName] = useState(''); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e && e.preventDefault(); setBusy(true); setErr(null);
    try { onSaved(await call('products.create', { productName: name })); } catch (x) { setErr(x); setBusy(false); }
  };
  return (
    <Modal title="Add product" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>Save product</Button></>}>
      <form onSubmit={save}>
        <Field label="Product name" error={err && (err.fields?.productName || err.message)}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} error={!!err} placeholder="e.g. Vitamin C 1000mg" />
        </Field>
        <p className="text-xs text-slate-500">You can add batches (manufacturing and expiry dates) after the product is saved.</p>
      </form>
    </Modal>
  );
}

export default function Products({ productId, nav, dataVersion, onChanged }) {
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const { data, error, loading, reload } = useQuery('products.list', { search }, [dataVersion]);

  if (productId) return <ProductProfile productId={productId} onBack={() => nav({ page: 'products' })} onChanged={onChanged} dataVersion={dataVersion} />;
  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search size={16} className="absolute left-3 top-3 text-slate-400" aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products by name…" aria-label="Search products" className="w-full rounded-md border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-brand-600" />
        </div>
        <Button variant="secondary" icon={Upload} onClick={() => setImporting(true)}>Import products</Button>
        <Button icon={Plus} onClick={() => setAdding(true)}>Add product</Button>
      </div>
      <ErrorBanner error={error} />
      <Card>
        {!data ? <Spinner /> : data.length === 0 ? (
          search ? <EmptyState icon={Search} title="No matching products">Try a different spelling, or add this product.</EmptyState>
            : <EmptyState icon={Pill} title="No products yet" action={<Button icon={Upload} onClick={() => setImporting(true)}>Import from QuickBooks</Button>}>Add products one by one, or import the item list exported from QuickBooks.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="px-4 py-2.5 text-left font-medium">Product</th><th className="px-4 py-2.5 text-right font-medium">Batches</th><th className="px-4 py-2.5 text-left font-medium">Next expiry</th><th className="w-8" /></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.productId} className="cursor-pointer border-b border-slate-100 hover:bg-brand-50/50" onClick={() => nav({ page: 'products', productId: p.productId })}>
                  <td className="px-4 py-2.5 font-medium">{p.productName}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{p.batchCount}</td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-600">{dmy(p.nextExpiry)}</td>
                  <td className="pr-3 text-slate-400"><ChevronRight size={16} aria-hidden="true" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {data && <p className="mt-2 text-xs text-slate-500">{data.length} product{data.length === 1 ? '' : 's'}{search ? ' found' : ''}</p>}
      {adding && <AddProduct onClose={() => setAdding(false)} onSaved={(p) => { setAdding(false); onChanged(); nav({ page: 'products', productId: p.productId }); }} />}
      {importing && <ImportDialog onClose={() => { setImporting(false); reload(); onChanged(); }} />}
    </div>
  );
}

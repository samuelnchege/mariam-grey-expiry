'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ipcMain, dialog, shell, app } = require('electron');
const { AppError } = require('./errors');
const D = require('./logic/dates');
const P = require('./services/products');
const B = require('./services/batches');
const I = require('./services/importer');
const R = require('./services/reports');
const S = require('./services/settings');

// ---------- validation: everything from the renderer is untrusted ----------
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const bad = (m = 'Invalid request.') => new AppError('BAD_REQUEST', m);
const id = (v) => { if (!Number.isSafeInteger(v) || v < 1) throw bad(); return v; };
const str = (v, max = 200) => { if (typeof v !== 'string' || v.length > max) throw bad(); return v; };
const optStr = (v, max = 200) => (v == null ? '' : str(v, max));
const KINDS = ['month', 'thisMonth', 'nextMonth', 'within3', 'within6', 'expired', 'all'];
const SORTS = ['product', 'batchNumber', 'manufacturing', 'expiry', 'status'];
function expiryArgs(a) {
  if (!isObj(a) || !isObj(a.filter) || !KINDS.includes(a.filter.kind)) throw bad();
  const f = { kind: a.filter.kind };
  if (f.kind === 'month') {
    if (!Number.isInteger(a.filter.year) || a.filter.year < 1900 || a.filter.year > 2200) throw bad();
    if (!Number.isInteger(a.filter.month) || a.filter.month < 1 || a.filter.month > 12) throw bad();
    f.year = a.filter.year; f.month = a.filter.month;
  }
  const sortKey = a.sortKey == null ? 'expiry' : a.sortKey;
  const sortDir = a.sortDir == null ? 'asc' : a.sortDir;
  if (!SORTS.includes(sortKey) || !['asc', 'desc'].includes(sortDir)) throw bad();
  return { filter: f, search: optStr(a.search, 100), sortKey, sortDir };
}
const batchInput = (a) => ({ batchNumber: optStr(a.batchNumber, 300), manufacturingDate: optStr(a.manufacturingDate, 30), expiryDate: optStr(a.expiryDate, 30) });

function registerIpc({ session, getWindow, isTrustedUrl }) {
  const imports = { current: null };
  let pendingRestore = null;

  const handle = (channel, fn, { beforeStart = false } = {}) => {
    ipcMain.handle(channel, async (event, args) => {
      try {
        const url = event.senderFrame && event.senderFrame.url;
        if (!isTrustedUrl(url)) throw bad('Request refused.');
        if (!beforeStart && !session.started) throw new AppError('NOT_STARTED', 'The application has not finished starting.');
        return { ok: true, data: await fn(args == null ? {} : args) };
      } catch (e) {
        if (!e.isAppError) console.error(`[ipc ${channel}]`, e);
        return { ok: false, error: { code: e.isAppError ? e.code : 'ERROR', message: e.isAppError ? e.message : 'Something went wrong. Your data has not been changed. Please try again.', fields: e.fields || null } };
      }
    });
  };
  const ctx = () => ({ db: session.db, today: session.today(), th: session.thresholds(), settings: S.getSettings(session.db) });

  handle('startup.run', () => session.startup(), { beforeStart: true });
  handle('time.status', () => session.status(), { beforeStart: true });
  handle('time.reverify', async () => { const v = await session.reverify(); return { ok: !!v.ok, status: session.status() }; });

  handle('dashboard.stats', () => { const c = ctx(); return B.dashboardStats(c.db, c.today, c.th); });

  handle('products.list', (a) => P.listProducts(session.db, { search: optStr(a.search, 100) }, session.today()));
  handle('products.get', (a) => { const c = ctx(); const p = P.getProduct(c.db, id(a.productId)); return { ...p, batches: B.listBatchesForProduct(c.db, p.productId, c.today, c.th) }; });
  handle('products.create', (a) => P.createProduct(session.db, str(a.productName ?? '', 1000)));
  handle('products.update', (a) => P.updateProduct(session.db, id(a.productId), str(a.productName ?? '', 1000)));
  handle('products.delete', (a) => P.deleteProduct(session.db, id(a.productId)));
  handle('batches.add', (a) => B.addBatch(session.db, id(a.productId), batchInput(a), session.nowIso()));
  handle('batches.update', (a) => B.updateBatch(session.db, id(a.batchId), batchInput(a)));
  handle('batches.delete', (a) => B.deleteBatch(session.db, id(a.batchId)));

  handle('expiry.query', (a) => { const c = ctx(); const q = expiryArgs(a); return { rows: B.queryExpiry(c.db, q, c.today, c.th), today: D.formatDMY(c.today) }; });

  // ---- QuickBooks Excel/CSV import ----
  handle('import.open', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Choose the exported QuickBooks item list', properties: ['openFile'], filters: [{ name: 'Excel or CSV', extensions: ['xlsx', 'csv', 'xls'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const file = r.filePaths[0];
    const table = await I.readImportFile(file);
    const token = crypto.randomUUID();
    imports.current = { token, table };
    const hint = table.headers.findIndex((h) => /^(item|product|name)/i.test(h));
    return { token, fileName: path.basename(file), headers: table.headers, sample: table.rows.slice(0, 5).map((r) => r.cells), rowCount: table.rows.length, suggestedColumn: hint >= 0 ? hint : 0 };
  });
  const classifyArgs = (a) => {
    if (!imports.current || imports.current.token !== a.token) throw new AppError('IMPORT_EXPIRED', 'Please choose the file again.');
    const excluded = new Set(Array.isArray(a.excluded) ? a.excluded.filter(Number.isInteger) : []);
    return I.classify(imports.current.table, a.column, I.loadExistingKeys(session.db), excluded);
  };
  handle('import.preview', (a) => { const items = classifyArgs(a); return { items, summary: I.summarize(items) }; });
  handle('import.commit', (a) => {
    const items = classifyArgs(a);
    const result = I.commitImport(session.db, items);
    imports.current = null;
    return { ...result, skipped: items.filter((i) => i.status !== 'new' && i.status !== 'excluded').slice(0, 2000) };
  });

  // ---- exports: re-run the same query as the screen so only the filtered results are exported ----
  const exportFile = async (kind, a) => {
    const c = ctx(); const q = expiryArgs(a);
    const rows = B.queryExpiry(c.db, q, c.today, c.th);
    if (rows.length === 0) throw new AppError('NOTHING_TO_EXPORT', 'There are no batches in the current results to export.');
    const report = R.buildReport(rows, { pharmacyName: c.settings.pharmacyName, filter: q.filter, today: c.today, reportBranding: c.settings.reportBranding, logo: S.getLogo(c.db) });
    const slug = q.filter.kind === 'month' ? `${q.filter.year}-${String(q.filter.month).padStart(2, '0')}` : `${q.filter.kind}_${c.today}`;
    const ext = kind === 'pdf' ? 'pdf' : 'xlsx';
    const r = await dialog.showSaveDialog(getWindow(), { title: kind === 'pdf' ? 'Save PDF report' : 'Save Excel report', defaultPath: path.join(app.getPath('documents'), `MariamGrey_Expiry_Report_${slug}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    try { if (kind === 'pdf') await R.exportPdf(report, r.filePath); else await R.exportExcel(report, r.filePath); }
    catch (e) { console.error(e); throw new AppError('EXPORT_FAILED', 'The report could not be saved. Close the file if it is open in another program, or choose a different location.'); }
    shell.showItemInFolder(r.filePath);
    return { path: r.filePath, count: rows.length };
  };
  handle('report.exportPdf', (a) => exportFile('pdf', a));
  handle('report.exportExcel', (a) => exportFile('xlsx', a));

  // ---- backup / restore ----
  handle('backup.create', async () => {
    const r = await dialog.showSaveDialog(getWindow(), { title: 'Save database backup', defaultPath: path.join(app.getPath('documents'), `MariamGrey_Expiry_Backup_${session.today()}.db`), filters: [{ name: 'Mariam Grey backup', extensions: ['db'] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    return session.createBackup(r.filePath);
  });
  handle('backup.pickRestore', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Choose a backup file', properties: ['openFile'], filters: [{ name: 'Mariam Grey backup', extensions: ['db'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const info = require('./services/backup').validateBackup(r.filePaths[0], session.openDb);
    pendingRestore = r.filePaths[0];
    return { fileName: path.basename(pendingRestore), ...info };
  });
  handle('backup.restore', async (a) => {
    if (a.confirm !== true || !pendingRestore) throw new AppError('NOT_CONFIRMED', 'Please choose a backup and confirm the restore.');
    const file = pendingRestore; pendingRestore = null;
    return session.restore(file);
  });

  // ---- settings ----
  handle('settings.get', () => {
    const c = ctx();
    return { settings: c.settings, logoDataUrl: S.logoDataUrl(c.db), time: session.status(), database: session.databaseInfo(),
      policy: 'Expired batches are permanently deleted automatically one calendar month after their expiry date, only when the application has verified the current date and time from the internet. If time cannot be trusted, nothing is deleted.' };
  });
  handle('settings.pickLogo', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Choose your logo', properties: ['openFile'], filters: [{ name: 'Images (PNG or JPG)', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    if (fs.statSync(r.filePaths[0]).size > S.MAX_LOGO_BYTES) throw new AppError('IMAGE_TOO_LARGE', 'That image is larger than 2 MB. Please choose a smaller file.');
    S.setLogo(session.db, fs.readFileSync(r.filePaths[0]));
    return { logoDataUrl: S.logoDataUrl(session.db) };
  });
  handle('settings.clearLogo', () => { S.clearLogo(session.db); return { settings: S.getSettings(session.db) }; });
  handle('settings.save', (a) => {
    if (!isObj(a)) throw bad();
    return S.saveSettings(session.db, { criticalDays: a.criticalDays, approachingMonths: a.approachingMonths, monitorMonths: a.monitorMonths, pharmacyName: a.pharmacyName, reportBranding: a.reportBranding });
  });
}
module.exports = { registerIpc, expiryArgs };

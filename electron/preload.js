'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Only these channels exist. The renderer gets no Node, no fs, no database.
const CHANNELS = new Set([
  'startup.run', 'time.status', 'time.reverify', 'dashboard.stats',
  'products.list', 'products.get', 'products.create', 'products.update', 'products.delete',
  'batches.add', 'batches.update', 'batches.delete',
  'expiry.query', 'import.open', 'import.preview', 'import.commit',
  'report.exportPdf', 'report.exportExcel',
  'backup.create', 'backup.pickRestore', 'backup.restore',
  'settings.get', 'settings.save', 'settings.pickLogo', 'settings.clearLogo'
]);
contextBridge.exposeInMainWorld('api', {
  call: (channel, args) => {
    if (!CHANNELS.has(channel)) return Promise.reject(new Error('Unknown request'));
    return ipcRenderer.invoke(channel, args === undefined ? null : args);
  }
});

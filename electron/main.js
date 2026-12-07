'use strict';
const path = require('path');
const { app, BrowserWindow, Menu, powerMonitor, shell } = require('electron');
const { Session } = require('./session');
const { registerIpc } = require('./ipc');
const { openDatabase } = require('./db');
const { verifyTime } = require('./time/verify');
const { sources, probe } = require('./time/sources');

const DEV = process.env.ELECTRON_DEV === '1';
const DEV_URL = 'http://localhost:5173/';
let win = null;

if (!app.requestSingleInstanceLock()) { app.quit(); } // two copies must never write the same database
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.setAppUserModelId('com.mariamgrey.expirydashboard');

const isTrustedUrl = (url) => !!url && (DEV ? url.startsWith(DEV_URL) : url.startsWith('file://'));

function createWindow() {
  win = new BrowserWindow({
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    width: 1320, height: 840, minWidth: 1024, minHeight: 680, backgroundColor: '#ffffff', title: 'Mariam Grey Expiry Dashboard',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: DEV }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!isTrustedUrl(url)) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  if (DEV) win.loadURL(DEV_URL); else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  if (!DEV) Menu.setApplicationMenu(null);
  const session = new Session({
    dataDir: app.getPath('userData'),
    verify: () => verifyTime({ probe, sources }),
    openDb: openDatabase
  });
  registerIpc({ session, getWindow: () => win, isTrustedUrl });
  createWindow();
  setInterval(() => session.tick().catch((e) => console.error('tick', e)), 30 * 1000);
  powerMonitor.on('suspend', () => session.onSuspend());
  powerMonitor.on('resume', () => session.onResume().catch(() => {}));
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());

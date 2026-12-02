import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, WifiOff, Clock, RefreshCw, Cross } from 'lucide-react';
import { call } from './api.js';
import { Button } from './components/ui.jsx';
import { Shell } from './components/Shell.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Products from './pages/Products.jsx';
import Expiry from './pages/Expiry.jsx';
import Backup from './pages/Backup.jsx';
import Settings from './pages/Settings.jsx';

function StartupScreen({ phase, failure, onRetry }) {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-white px-8 text-center">
      <span className="mb-5 rounded-xl bg-brand-600 p-3 text-white"><Cross size={30} strokeWidth={3} aria-hidden="true" /></span>
      <h1 className="text-2xl font-semibold text-slate-900">Mariam Grey Expiry Dashboard</h1>
      {phase === 'failed' ? (
        <div className="mt-8 max-w-lg" role="alert">
          <div className="mb-3 flex justify-center text-amber-600">{failure.kind === 'no-internet' ? <WifiOff size={34} /> : <Clock size={34} />}</div>
          <p className="text-slate-700">{failure.message}</p>
          <Button className="mt-5" icon={RefreshCw} onClick={onRetry}>Try again</Button>
        </div>
      ) : (
        <div className="mt-8 flex items-center gap-2.5 text-slate-600"><Loader2 className="animate-spin" size={20} />Checking the internet and verifying the current date and time…</div>
      )}
    </div>
  );
}

export default function App() {
  const [phase, setPhase] = useState('starting'); // starting | failed | ready
  const [failure, setFailure] = useState(null);
  const [status, setStatus] = useState(null);
  const [nowMs, setNowMs] = useState(null);
  const anchor = useRef(null);           // { utcMs, perf } so the header clock ticks locally between polls
  const [route, setRoute] = useState({ page: 'dashboard' });
  const [dataVersion, setDataVersion] = useState(0);

  const applyStatus = useCallback((s) => {
    setStatus(s);
    if (s && s.started) { anchor.current = { utcMs: s.utcMs, perf: performance.now() }; setNowMs(s.utcMs); }
  }, []);
  const start = useCallback(async () => {
    setPhase('starting');
    try {
      const r = await call('startup.run');
      if (!r.ok) { setFailure(r); setPhase('failed'); return; }
      applyStatus(await call('time.status'));
      setPhase('ready');
    } catch (e) { setFailure({ kind: 'time-service', message: e.message }); setPhase('failed'); }
  }, [applyStatus]);
  useEffect(() => { start(); }, [start]);

  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const tick = setInterval(() => { if (anchor.current) setNowMs(anchor.current.utcMs + (performance.now() - anchor.current.perf)); }, 1000);
    const poll = setInterval(() => call('time.status').then(applyStatus).catch(() => {}), 15000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [phase, applyStatus]);

  const nav = useCallback((r) => setRoute(r), []);
  const changed = useCallback(() => { setDataVersion((v) => v + 1); call('time.status').then(applyStatus).catch(() => {}); }, [applyStatus]);

  if (phase !== 'ready') return <StartupScreen phase={phase} failure={failure} onRetry={start} />;
  const common = { nav, status, dataVersion, onChanged: changed };
  return (
    <Shell page={route.page} onNav={nav} nowMs={nowMs} status={status}>
      {route.page === 'dashboard' && <Dashboard {...common} />}
      {route.page === 'products' && <Products {...common} productId={route.productId} />}
      {route.page === 'calendar' && <Expiry {...common} mode="calendar" initialFilter={route.filter} />}
      {route.page === 'reports' && <Expiry {...common} mode="reports" initialFilter={route.filter} />}
      {route.page === 'backup' && <Backup {...common} />}
      {route.page === 'settings' && <Settings {...common} onStatus={applyStatus} />}
    </Shell>
  );
}

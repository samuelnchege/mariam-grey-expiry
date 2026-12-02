import { useCallback, useEffect, useRef, useState } from 'react';

/** Calls the main process through the preload bridge. Throws Error{code,fields} on failure. */
export async function call(channel, args) {
  const r = await window.api.call(channel, args);
  if (!r.ok) {
    const e = new Error(r.error.message);
    e.code = r.error.code; e.fields = r.error.fields;
    throw e;
  }
  return r.data;
}

/** Loads data and reloads when `deps` change or reload() is called. Keeps old data visible while reloading. */
export function useQuery(channel, args, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const run = useCallback(() => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    call(channel, args).then(
      (data) => n === seq.current && setState({ data, error: null, loading: false }),
      (error) => n === seq.current && setState((s) => ({ ...s, error, loading: false }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, JSON.stringify(args)]);
  useEffect(() => { run(); }, [run, ...deps]);
  return { ...state, reload: run };
}

export const dmy = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
const lagos = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export const fmtLagos = (ms) => lagos.format(new Date(ms)).replace(',', '');
export const fmtBytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

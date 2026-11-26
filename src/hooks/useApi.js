import { useCallback, useEffect, useState } from 'react';

/* Custom hook: runs an async loader and gives back { data, loading, error, reload }.
   Whenever `deps` change (a filter, the page number) it loads again. The previous data stays on
   screen while the new data loads, so the table does not flash empty. */
export function useApi(loader, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;                                  // ignore the answer if the component moved on
    setState((s) => ({ ...s, loading: true, error: null }));
    loader()
      .then((data) => { if (!cancelled) setState({ data, loading: false, error: null }); })
      .catch((error) => { if (!cancelled) setState((s) => ({ data: s.data, loading: false, error })); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

// Returns `value` only after it stopped changing for `delay` ms (so searching does not call the API on every key press)
export function useDebounce(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

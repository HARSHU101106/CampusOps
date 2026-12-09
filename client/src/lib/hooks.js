import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Loads data with loading + error state. `reload()` refetches. */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    return fnRef.current()
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => setState({ data: null, error, loading: false }));
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run(); }, deps);
  return { ...state, reload: run };
}

/** Browser GPS. `locate()` resolves to {lat, lng, accuracy} or throws a readable error. */
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share its location.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Location permission was denied. Allow location access for this site and try again.' : 'Could not get your location. Move to an open area and try again.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );
  });
}

/** Keeps the active tab in the URL (?tab=...) so links and refreshes land on the same tab. */
export function useTab(valid, fallback) {
  const [params, setParams] = useSearchParams();
  const t = params.get('tab');
  const tab = valid.includes(t) ? t : fallback;
  return [tab, (k) => setParams(k === fallback ? {} : { tab: k }, { replace: true })];
}

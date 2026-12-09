import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still checking, null = signed out
  const [settings, setSettings] = useState(null);

  const loadSettings = useCallback(() => api('/settings').then(setSettings).catch(() => {}), []);

  useEffect(() => {
    api('/auth/me').then((r) => { setUser(r.user); loadSettings(); }).catch(() => setUser(null));
    const out = () => setUser(null);
    window.addEventListener('campusops:unauthorized', out);
    return () => window.removeEventListener('campusops:unauthorized', out);
  }, [loadSettings]);

  const login = async (email, password) => {
    const r = await api('/auth/login', { method: 'POST', body: { email, password } });
    setUser(r.user);
    loadSettings();
  };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setUser(null); };

  return <AuthContext.Provider value={{ user, settings, reloadSettings: loadSettings, login, logout }}>{children}</AuthContext.Provider>;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearToken, getToken, setToken } from '../api/client.js';

/* Who is logged in. Any component can call useAuth() to get the user and the login / logout functions.
   (Context API: the value is shared without passing props down through every component.) */
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);      // false while we check a saved token after a page reload

  // On first load: if a token is saved, ask the server who it belongs to
  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api.get('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => clearToken())
      .finally(() => setReady(true));
  }, []);

  // The API client fires this event when the server answers 401 (token expired or invalid)
  useEffect(() => {
    const onUnauthorized = () => { clearToken(); setUser(null); };
    window.addEventListener('vs:unauthorized', onUnauthorized);
    return () => window.removeEventListener('vs:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback((fields) => api.post('/auth/register', fields), []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* even if the server is unreachable, log out locally */ }
    clearToken();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, login, register, logout }), [user, ready, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

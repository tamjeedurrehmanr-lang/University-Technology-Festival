import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { getCurrentUser, registerParticipant, signIn as requestSignIn } from '../services/authService.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('festival-token')));

  const signOut = useCallback(() => {
    localStorage.removeItem('festival-token');
    setUser(null);
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('festival-token')) return;
    getCurrentUser().then(setUser).catch(signOut).finally(() => setLoading(false));
  }, [signOut]);

  const signIn = useCallback(async (credentials) => {
    const result = await requestSignIn(credentials);
    localStorage.setItem('festival-token', result.token);
    setUser(result.user);
    return result.user;
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    signIn,
    signOut,
    register: registerParticipant,
    setUser
  }), [user, loading, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}


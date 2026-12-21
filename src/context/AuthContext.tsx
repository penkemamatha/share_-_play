import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOutFirebase, signInWithGoogle } from '../lib/firebase.ts';
import { apiFetch, getMemoryAuthToken, setMemoryAuthToken } from '../services/api.ts';
import type { AppUser, UserSettingsData } from '../types/shared.ts';

const DEFAULT_SETTINGS: UserSettingsData = {
  autoGameInvite: false,
  gameWhileTransfer: true,
  transferPriority: 'balanced',
  autoResumeTransfer: true,
  showDualStatus: true,
  notifyFileReceived: true,
  notifyTransferCompleted: true,
  notifyTransferInterrupted: true,
  notifyGameInvitation: true,
  notifyGameResults: true,
  themeMode: 'dark',
  accentColor: 'blue',
  requirePinConfirmation: false,
  allowRelayFallback: true,
};

interface AuthContextValue {
  user: AppUser | null;
  settings: UserSettingsData;
  authToken: string | null;
  loading: boolean;
  loginWithCredentials: (identifier: string, password: string) => Promise<void>;
  registerAccount: (payload: {
    fullName: string;
    email: string;
    mobileNumber: string;
    password: string;
    confirmPassword: string;
  }) => Promise<void>;
  loginWithGooglePopup: () => Promise<void>;
  logout: () => Promise<void>;
  updateSettings: (partial: Partial<UserSettingsData>) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [settings, setSettings] = useState<UserSettingsData>(DEFAULT_SETTINGS);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Sync Tailwind dark mode class whenever settings.themeMode changes
  useEffect(() => {
    const applyTheme = () => {
      const root = document.documentElement;
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const useDark =
        settings.themeMode === 'dark' || (settings.themeMode === 'system' && prefersDark);
      root.classList.toggle('dark', useDark);
    };
    applyTheme();
  }, [settings.themeMode]);

  const hydrateFromServer = useCallback(async () => {
    try {
      const data = await apiFetch<{
        user: AppUser;
        settings: UserSettingsData;
        token?: string;
      }>('/api/auth/me');
      setUser(data.user);
      if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
      if (data.token) {
        setMemoryAuthToken(data.token);
        setAuthToken(data.token);
      } else {
        setAuthToken(getMemoryAuthToken());
      }
    } catch {
      setUser(null);
      setMemoryAuthToken(null);
      setAuthToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    hydrateFromServer();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && !getMemoryAuthToken()) {
        try {
          const idToken = await fbUser.getIdToken();
          setMemoryAuthToken(idToken);
          const data = await apiFetch<{
            user: AppUser;
            settings: UserSettingsData;
            token: string;
          }>('/api/auth/firebase-sync', {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}` },
          });
          setMemoryAuthToken(data.token);
          setAuthToken(data.token);
          setUser(data.user);
          if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        } catch {
          // Ignore silent Firebase sync errors on boot
        }
      }
    });
    return () => unsub();
  }, [hydrateFromServer]);

  const loginWithCredentials = useCallback(async (identifier: string, password: string) => {
    const data = await apiFetch<{
      user: AppUser;
      token: string;
      settings: UserSettingsData;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    setMemoryAuthToken(data.token);
    setAuthToken(data.token);
    setUser(data.user);
    if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
  }, []);

  const registerAccount = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      mobileNumber: string;
      password: string;
      confirmPassword: string;
    }) => {
      const data = await apiFetch<{
        user: AppUser;
        token: string;
        settings: UserSettingsData;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMemoryAuthToken(data.token);
      setAuthToken(data.token);
      setUser(data.user);
      if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
    },
    []
  );

  const loginWithGooglePopup = useCallback(async () => {
    const cred = await signInWithGoogle();
    const idToken = await cred.user.getIdToken();
    const data = await apiFetch<{
      user: AppUser;
      token: string;
      settings: UserSettingsData;
    }>('/api/auth/firebase-sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    setMemoryAuthToken(data.token);
    setAuthToken(data.token);
    setUser(data.user);
    if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local cleanup
    }
    try {
      await logOutFirebase();
    } catch {
      // Ignore if not signed in via Firebase
    }
    setMemoryAuthToken(null);
    setAuthToken(null);
    setUser(null);
  }, []);

  const updateSettings = useCallback(async (partial: Partial<UserSettingsData>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    const data = await apiFetch<{ settings: UserSettingsData }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(partial),
    });
    if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        authToken,
        loading,
        loginWithCredentials,
        registerAccount,
        loginWithGooglePopup,
        logout,
        updateSettings,
        refreshUser: hydrateFromServer,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

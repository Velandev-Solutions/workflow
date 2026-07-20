import { create } from 'zustand';
import { api } from '../api/client';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  bio?: string | null;
  timezone?: string;
  isEmailVerified?: boolean;
  isActive?: boolean;
  orgRole: 'owner' | 'admin' | 'member'; // org-level role
  orgId?: string | null;
}


interface AuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  authChecked: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearAuth: () => void;
  checkAuth: () => Promise<void>;
  setToken: (token: string) => void;
  setUser: (user: User) => void;
  setAuth: (token: string, user: User) => void;
}

// Single-flight guard: React StrictMode mounts effects twice in dev, and two
// concurrent refresh calls with the same cookie would trip token-reuse detection.
let checkAuthPromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  isAuthenticated: false,
  authChecked: false,

  setToken: (token: string) => {
    set({ accessToken: token });
  },

  setUser: (user: User) => {
    set({ user });
  },

  setAuth: (token: string, user: User) => {
    set({ user, accessToken: token, isAuthenticated: true });
  },

  login: async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    const { token, user } = res.data.data;
    set({ user, accessToken: token, isAuthenticated: true });
  },

  // Clears local state only — used by the interceptor when refresh fails (no API call)
  clearAuth: () => {
    set({ user: null, accessToken: null, isAuthenticated: false });
  },

  // Full logout: invalidate server refresh token, then clear state regardless
  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore — token may already be expired
    } finally {
      set({ user: null, accessToken: null, isAuthenticated: false });
    }
  },

  // Called once on mount. The access token lives only in memory, so after a page
  // reload we must exchange the refresh cookie for a new access token first.
  checkAuth: async () => {
    if (!checkAuthPromise) {
      checkAuthPromise = (async () => {
        try {
          const res = await api.post('/auth/refresh');
          const { token, user } = res.data.data;
          set({ user, accessToken: token, isAuthenticated: true, authChecked: true });
        } catch {
          set({ user: null, accessToken: null, isAuthenticated: false, authChecked: true });
        } finally {
          checkAuthPromise = null;
        }
      })();
    }
    return checkAuthPromise;
  },
}));

// Attach the in-memory access token to every outgoing request
api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

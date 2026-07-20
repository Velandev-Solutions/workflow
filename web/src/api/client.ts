import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3001/api/v1',
  withCredentials: true,
});

// Routes that must NEVER be retried on 401 — they are part of the auth flow itself
const AUTH_ROUTES = ['/auth/refresh', '/auth/logout', '/auth/login', '/auth/register', '/auth/me'];

// Single in-flight refresh promise so concurrent 401s share one refresh call
let refreshPromise: Promise<void> | null = null;


api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const requestUrl: string = originalRequest?.url || '';

    // Don't retry if: already retried, or the failing request IS an auth route
    const isAuthRoute = AUTH_ROUTES.some((r) => requestUrl.includes(r));
    if (error.response?.status === 403) {
      import('../components/Toast').then(({ toast }) => {
        toast('error', "You don't have permission to do that.");
      });
    }

    if (error.response?.status === 401 && !originalRequest._retry && !isAuthRoute) {
      originalRequest._retry = true;
      try {
        // Deduplicate: if a refresh is already in flight, wait for it
        if (!refreshPromise) {
          refreshPromise = api.post('/auth/refresh').then((res) => {
            // Store the new access token so subsequent requests use it
            const newToken = res.data?.data?.token;
            if (newToken) {
              import('../store/authStore').then(({ useAuthStore }) => {
                useAuthStore.getState().setToken(newToken);
              });
            }
            refreshPromise = null;
          }).catch((e) => {
            refreshPromise = null;
            throw e;
          });
        }
        await refreshPromise;
        // Attach the new token to the retried request
        const { useAuthStore } = await import('../store/authStore');
        const token = useAuthStore.getState().accessToken;
        if (token && originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${token}`;
        }
        return api(originalRequest);
      } catch {
        // Refresh failed — clear auth state without making another API call
        // then redirect to login
        const { useAuthStore } = await import('../store/authStore');
        useAuthStore.getState().clearAuth();
        window.location.href = '/login';
        return Promise.reject(error);
      }
    }
    return Promise.reject(error);
  }
);

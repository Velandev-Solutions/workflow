import { QueryClient } from '@tanstack/react-query';

// Single shared instance — imported by App.tsx (provider) and socketStore.ts
// (cache invalidation from live socket events), which would otherwise be a
// circular import if the client only lived in App.tsx.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 }
  }
});

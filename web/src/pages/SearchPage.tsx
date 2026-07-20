import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Search, X, FolderKanban } from 'lucide-react';
import { PriorityBadge } from '../components/PriorityBadge';
import { StatusBadge } from '../components/StatusBadge';

export default function SearchPage() {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Single combined-search endpoint — same one the ⌘K command palette uses
  const { data, isLoading } = useQuery({
    queryKey: ['search', debouncedQuery],
    queryFn: () => api.get(`/search?q=${encodeURIComponent(debouncedQuery)}`).then(r => r.data.data),
    enabled: debouncedQuery.length > 1
  });

  const issues: any[] = data?.issues || [];
  const projects: any[] = data?.projects || [];
  const hasResults = issues.length > 0 || projects.length > 0;
  const isSearching = debouncedQuery.length > 1;

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">Search</h1>

      <div className="relative mb-6">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoFocus
          placeholder="Search issues, projects..."
          className="w-full pl-10 pr-10 py-3 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent shadow-sm"
        />
        {query && (
          <button
            onClick={() => { setQuery(''); setDebouncedQuery(''); }}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {isSearching && isLoading && (
        <div className="text-center py-8 text-gray-400">Searching...</div>
      )}

      {isSearching && !isLoading && (
        <>
          {!hasResults && (
            <div className="text-center py-12 text-gray-500 dark:text-gray-400">
              No results for "{debouncedQuery}"
            </div>
          )}

          {projects.length > 0 && (
            <div className="mb-6">
              <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Projects</h2>
              <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
                {projects.map((p: any) => (
                  <Link key={p.id} to={`/projects/${p.id}/board`} className="flex items-center gap-3 p-3 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold" style={{ backgroundColor: p.color || '#3B82F6' }}>
                      {p.key?.slice(0, 2)}
                    </div>
                    <div>
                      <div className="text-sm font-medium text-gray-900 dark:text-white">{p.name}</div>
                      <div className="text-xs text-gray-500">{p.key}</div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {issues.length > 0 && (
            <div>
              <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Issues</h2>
              <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
                {issues.map((issue: any) => (
                  <Link key={issue.id} to={`/projects/${issue.project?.id || issue.projectId}/issues/${issue.id}`} className="flex items-center gap-3 p-3 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <PriorityBadge priority={issue.priority} showLabel={false} />
                    <span className="text-xs text-gray-400 font-mono">#{issue.issueNumber}</span>
                    <span className="flex-1 text-sm text-gray-800 dark:text-gray-200 truncate">{issue.title}</span>
                    {issue.status && <StatusBadge name={issue.status.name} color={issue.status.color} size="sm" />}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {!isSearching && (
        <div className="text-center py-12 text-gray-400 dark:text-gray-600">
          <Search size={40} className="mx-auto mb-3" />
          <p className="text-sm">Type at least 2 characters to search</p>
        </div>
      )}
    </div>
  );
}

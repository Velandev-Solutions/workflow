import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, Hash, X } from 'lucide-react';
import { api } from '../api/client';

interface CommandPaletteProps {
  onClose: () => void;
}

export function CommandPalette({ onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const { data } = useQuery({
    queryKey: ['search', debouncedQuery],
    queryFn: () => api.get(`/search?q=${encodeURIComponent(debouncedQuery)}`).then(r => r.data.data),
    enabled: debouncedQuery.length >= 2,
    staleTime: 10_000
  });

  const issues: any[] = data?.issues || [];
  const projects: any[] = data?.projects || [];

  const handleSelectIssue = (issue: any) => {
    navigate(`/projects/${issue.project?.id || issue.projectId}/issues/${issue.id}`);
    onClose();
  };

  const handleSelectProject = (project: any) => {
    navigate(`/projects/${project.id}/board`);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center pt-[15vh] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-gray-200 dark:border-gray-700"
        onClick={e => e.stopPropagation()}
      >
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-4 border-b border-gray-200 dark:border-gray-700">
          <Search size={20} className="text-gray-400 flex-shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search issues, projects..."
            className="flex-1 bg-transparent text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none text-base"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X size={16} />
            </button>
          )}
          <kbd className="text-xs text-gray-400 border border-gray-200 dark:border-gray-600 rounded px-1.5 py-0.5">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-96 overflow-y-auto">
          {debouncedQuery.length < 2 && (
            <div className="px-4 py-8 text-center text-gray-400 text-sm">
              Type at least 2 characters to search issues and projects...
            </div>
          )}

          {debouncedQuery.length >= 2 && issues.length === 0 && projects.length === 0 && (
            <div className="px-4 py-8 text-center text-gray-400 text-sm">
              No results for &quot;{debouncedQuery}&quot;
            </div>
          )}

          {projects.length > 0 && (
            <div>
              <div className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wider bg-gray-50 dark:bg-gray-700/50">
                Projects
              </div>
              {projects.map((p: any) => (
                <button
                  key={p.id}
                  onClick={() => handleSelectProject(p)}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 text-left transition-colors"
                >
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
                    style={{ backgroundColor: p.color || '#3B82F6' }}
                  >
                    {p.key?.slice(0, 2)}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-gray-900 dark:text-white">{p.name}</div>
                    <div className="text-xs text-gray-400">{p.key}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {issues.length > 0 && (
            <div>
              <div className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wider bg-gray-50 dark:bg-gray-700/50">
                Issues
              </div>
              {issues.map((i: any) => (
                <button
                  key={i.id}
                  onClick={() => handleSelectIssue(i)}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 text-left transition-colors"
                >
                  <Hash size={14} className="text-gray-400 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-900 dark:text-white truncate">{i.title}</div>
                    <div className="text-xs text-gray-400">
                      {i.project?.key}-{i.issueNumber}
                    </div>
                  </div>
                  {i.status && (
                    <span
                      className="text-xs px-2 py-0.5 rounded-full flex-shrink-0"
                      style={{
                        backgroundColor: i.status.color + '20',
                        color: i.status.color,
                      }}
                    >
                      {i.status.name}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer hint */}
        <div className="px-4 py-2.5 border-t border-gray-100 dark:border-gray-700 flex items-center gap-4 text-xs text-gray-400">
          <span><kbd className="font-mono">↑↓</kbd> Navigate</span>
          <span><kbd className="font-mono">↵</kbd> Select</span>
          <span><kbd className="font-mono">Esc</kbd> Close</span>
        </div>
      </div>
    </div>
  );
}

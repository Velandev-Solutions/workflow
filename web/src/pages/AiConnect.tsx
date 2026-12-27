import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { toast } from '../components/Toast';
import { apiError } from '../components/planner/types';
import { Copy, KeyRound, Plus, Terminal, Trash2, Check, Bot } from 'lucide-react';

const SCOPE_LABELS: Record<string, string> = {
  'context:read': 'Read projects, team skills, availability & blockers',
  'projects:write': 'Create projects, add staff to them, briefs & reference UI screenshots',
  'plans:import': 'Import AI-generated plans into review drafts',
  'daily:assign': 'Create daily tasks and suggest who does them',
  'daily:publish': 'Publish daily plans & notify employees',
};

export default function AiConnect() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['context:read', 'projects:write', 'plans:import', 'daily:assign']);
  const [expiresInDays, setExpiresInDays] = useState('90');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['api-tokens'],
    queryFn: () => api.get('/tokens').then(r => r.data),
  });

  const create = useMutation({
    mutationFn: () =>
      api.post('/tokens', {
        name: name.trim(),
        scopes,
        expiresInDays: expiresInDays ? Number(expiresInDays) : null,
      }),
    onSuccess: res => {
      setCreatedToken(res.data.data.token);
      setName('');
      qc.invalidateQueries({ queryKey: ['api-tokens'] });
      toast('success', 'AI connection token created — copy it now');
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not create token')),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/tokens/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['api-tokens'] });
      toast('success', 'Token revoked');
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not revoke token')),
  });

  const toggleScope = (s: string) =>
    setScopes(prev => (prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]));

  const copy = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api/v1').replace(/\/$/, '');
  const tokenPlaceholder = createdToken || 'fd_live_YOUR_TOKEN_HERE';

  const curlExample = `curl -s "${apiBase}/ai-bridge/context" \\
  -H "Authorization: Bearer ${tokenPlaceholder}"`;

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        flowdesk: {
          command: 'node',
          args: ['c:/prod/workflow/api/dist/mcp/server.js'],
          env: {
            FLOWDESK_API_URL: apiBase,
            FLOWDESK_API_TOKEN: tokenPlaceholder,
          },
        },
      },
    },
    null,
    2,
  );

  if (error) {
    return (
      <div className="p-8 text-center text-sm text-rose-600">
        {(error as any)?.response?.data?.error?.message || 'Only admins and project managers can manage remote AI connections.'}
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <Bot size={24} className="text-purple-600" /> Remote AI Connect
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          Connect external AI tools (Claude Desktop, Antigravity, Cursor, ChatGPT actions, or scripts) to create projects, add staff to them, and prepare plans and daily tasks with a suggested person for each. Nobody is assigned until you approve: plans on the project's AI Planner page, daily tasks in Daily Dispatch.
        </p>
      </div>

      {/* Create Token */}
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <KeyRound size={16} className="text-blue-600" /> Create Scoped AI Token
        </h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-gray-500 mb-1">Connection Name</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Claude Desktop — Lead Laptop"
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Expires (days)</label>
            <input type="number" min="1" max="365" value={expiresInDays} onChange={e => setExpiresInDays(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-2">
          {Object.entries(SCOPE_LABELS).map(([scope, desc]) => (
            <label key={scope} className="flex items-start gap-2 text-xs p-2 rounded-lg border border-gray-100 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/40">
              <input type="checkbox" checked={scopes.includes(scope)} onChange={() => toggleScope(scope)} className="mt-0.5 rounded" />
              <span>
                <span className="font-mono font-semibold text-gray-900 dark:text-white">{scope}</span>
                <span className="block text-gray-500">{desc}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-end">
          <button
            onClick={() => create.mutate()}
            disabled={name.trim().length < 2 || scopes.length === 0 || create.isPending}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50"
          >
            <Plus size={14} /> Generate Token
          </button>
        </div>

        {createdToken && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 space-y-2">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">
              Copy this token now — for security, it will never be shown again.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-gray-900 rounded-lg border border-amber-200 dark:border-amber-800 break-all">
                {createdToken}
              </code>
              <button onClick={() => copy(createdToken, 'token')} className="px-3 py-2 text-xs font-medium rounded-lg bg-amber-600 text-white flex items-center gap-1">
                {copiedKey === 'token' ? <Check size={13} /> : <Copy size={13} />} Copy
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Active Tokens */}
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Active & Revoked Tokens</h2>
        </div>
        {isLoading ? (
          <div className="p-6 text-center text-sm text-gray-400">Loading tokens…</div>
        ) : (data?.data ?? []).length === 0 ? (
          <div className="p-6 text-center text-sm text-gray-500">No tokens yet.</div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {(data?.data ?? []).map((t: any) => (
              <div key={t.id} className="px-5 py-3 flex flex-wrap items-center gap-3 text-xs">
                <div className="flex-1 min-w-[200px]">
                  <div className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                    {t.name}
                    <code className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                      {t.prefix}…
                    </code>
                    {t.revokedAt && <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">Revoked</span>}
                  </div>
                  <div className="text-gray-400 mt-0.5">
                    Scopes: {(t.scopes || []).join(', ')} · Last used: {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString() : 'Never'}
                  </div>
                </div>
                {!t.revokedAt && (
                  <button onClick={() => revoke.mutate(t.id)} className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20">
                    <Trash2 size={12} /> Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Snippets */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Terminal size={14} /> MCP Server Config (Claude / Antigravity / Cursor)
            </h3>
            <button onClick={() => copy(mcpSnippet, 'mcp')} className="text-xs text-blue-600 flex items-center gap-1">
              {copiedKey === 'mcp' ? <Check size={12} /> : <Copy size={12} />} Copy
            </button>
          </div>
          <pre className="text-[11px] font-mono bg-gray-50 dark:bg-gray-900 rounded-lg p-3 overflow-x-auto text-gray-700 dark:text-gray-300">
            {mcpSnippet}
          </pre>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Terminal size={14} /> REST API Quick Test
            </h3>
            <button onClick={() => copy(curlExample, 'curl')} className="text-xs text-blue-600 flex items-center gap-1">
              {copiedKey === 'curl' ? <Check size={12} /> : <Copy size={12} />} Copy
            </button>
          </div>
          <pre className="text-[11px] font-mono bg-gray-50 dark:bg-gray-900 rounded-lg p-3 overflow-x-auto text-gray-700 dark:text-gray-300">
            {curlExample}
          </pre>
          <p className="text-[11px] text-gray-500">
            Endpoints: <code className="font-mono">GET /ai-bridge/context</code>, <code className="font-mono">POST /ai-bridge/projects</code>, <code className="font-mono">POST /ai-bridge/projects/:id/members</code>, <code className="font-mono">POST /ai-bridge/projects/:id/plans/import</code>, <code className="font-mono">POST /ai-bridge/daily/assign</code>.
          </p>
        </div>
      </div>
    </div>
  );
}

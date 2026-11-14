/**
 * Read-only GitHub repository context for the planner.
 *
 * Security notes:
 *  - Only github.com URLs are accepted, and the only host we ever call is api.github.com,
 *    so a brief cannot be used to make the server fetch arbitrary URLs (SSRF).
 *  - owner/repo are validated against GitHub's own naming rules before being put in a URL.
 *  - Everything returned is treated as untrusted data by the prompt (see claude.ts).
 */

export interface RepoRef {
  owner: string;
  repo: string;
  /** branch hinted by a /tree/<branch> URL (first path segment only) */
  branch?: string;
}

export interface RepoFile {
  path: string;
  content: string;
}

export interface RepoContext {
  fullName: string;
  description: string | null;
  defaultBranch: string;
  branch: string;
  language: string | null;
  topics: string[];
  /** newline-separated file paths, shallowest first */
  treeSummary: string;
  files: RepoFile[];
  notes: string[];
}

export type RepoErrorCode = 'BAD_URL' | 'NOT_FOUND' | 'FORBIDDEN' | 'RATE_LIMITED' | 'UPSTREAM';

export class RepoError extends Error {
  constructor(public code: RepoErrorCode, message: string) {
    super(message);
    this.name = 'RepoError';
  }
}

/** Locale-independent comparison, so output is identical on every server. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function parseGithubUrl(input: string): RepoRef | null {
  const value = input.trim();
  if (!value || value.length > 300) return null;

  let owner: string | undefined;
  let repo: string | undefined;
  let rest: string[] = [];

  const ssh = value.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i);
  if (ssh) {
    [, owner, repo] = ssh;
  } else {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:') return null;
    if (!['github.com', 'www.github.com'].includes(url.hostname.toLowerCase())) return null;
    if (url.username || url.password || url.port) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, '');
    rest = parts.slice(2);
  }

  if (!owner || !repo || !OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..') return null;

  const ref: RepoRef = { owner, repo };
  if (rest[0] === 'tree' && rest[1]) {
    try {
      ref.branch = decodeURIComponent(rest[1]);
    } catch {
      /* ignore malformed branch hint */
    }
  }
  return ref;
}

// ─── file selection ─────────────────────────────────────────────────────────

const IGNORED_DIR = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.git|\.next|\.nuxt|\.turbo|\.cache|__pycache__|\.venv|venv|target|bin|obj|\.idea|\.vscode)\//;
const IGNORED_FILE = /(\.(png|jpe?g|gif|webp|ico|svg|pdf|zip|gz|tar|woff2?|ttf|eot|mp[34]|mov|lock|map|min\.js|min\.css|db|sqlite)$)|(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;

/** [pattern, score] — higher score = read first. Matched against the full path. */
const KEY_FILE_RULES: Array<[RegExp, number]> = [
  [/^readme(\.\w+)?$/i, 100],
  [/(^|\/)package\.json$/, 90],
  [/^(pyproject\.toml|requirements\.txt|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|composer\.json|Gemfile)$/, 90],
  [/(^|\/)schema\.prisma$/, 85],
  [/(^|\/)(openapi|swagger)\.(ya?ml|json)$/i, 85],
  [/^(docker-compose[^/]*\.ya?ml|Dockerfile)$/, 70],
  [/(^|\/)\.env\.example$/, 70],
  [/^(docs?|documentation)\/[^/]+\.md$/i, 60],
  [/^(src|app|server|api|backend|lib)\/(server|index|main|app)\.(t|j)sx?$/, 65],
  [/^(src|app)\/App\.(t|j)sx$/, 60],
  [/(^|\/)routes?\/[^/]+\.(t|j)s$/, 45],
  [/(^|\/)(models?|entities)\/[^/]+\.(t|j|py)s?$/, 40],
  [/^(next|vite|nuxt|svelte|astro)\.config\.\w+$/, 40],
  [/^(CONTRIBUTING|ARCHITECTURE)\.md$/i, 50],
];

function scorePath(path: string): number {
  let best = 0;
  for (const [re, score] of KEY_FILE_RULES) if (re.test(path)) best = Math.max(best, score);
  // Prefer shallow files when scores tie
  return best === 0 ? 0 : best - path.split('/').length * 0.5;
}

export function selectKeyFiles(
  tree: Array<{ path: string; size?: number }>,
  maxFiles: number,
  maxFileBytes: number,
): string[] {
  return tree
    .filter((e) => !IGNORED_DIR.test(`${e.path}`) && !IGNORED_FILE.test(e.path) && (e.size ?? 0) <= maxFileBytes * 25)
    .map((e) => ({ path: e.path, score: scorePath(e.path) }))
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || byCodePoint(a.path, b.path))
    .slice(0, maxFiles)
    .map((e) => e.path);
}

// ─── fetching ───────────────────────────────────────────────────────────────

export interface FetchOptions {
  token?: string;
  fetchImpl?: typeof fetch;
  maxFiles?: number;
  maxFileChars?: number;
  maxTotalChars?: number;
  maxTreePaths?: number;
  timeoutMs?: number;
}

const API = 'https://api.github.com';

export async function fetchRepoContext(ref: RepoRef, opts: FetchOptions = {}): Promise<RepoContext> {
  const doFetch = opts.fetchImpl ?? fetch;
  const maxFiles = opts.maxFiles ?? 14;
  const maxFileChars = opts.maxFileChars ?? 8_000;
  const maxTotalChars = opts.maxTotalChars ?? 60_000;
  const maxTreePaths = opts.maxTreePaths ?? 500;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'flowdesk-planner',
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  const call = async (path: string, extra: Record<string, string> = {}) => {
    let res: Response;
    try {
      res = await doFetch(`${API}${path}`, {
        headers: { ...headers, ...extra },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new RepoError('UPSTREAM', 'Could not reach GitHub. Try again in a moment.');
    }
    return res;
  };

  const explain = (res: Response): RepoError => {
    if (res.status === 404) {
      return new RepoError(
        'NOT_FOUND',
        opts.token
          ? 'Repository not found, or the configured GitHub token cannot access it.'
          : 'Repository not found. If it is private, the server needs a GITHUB_TOKEN with read access.',
      );
    }
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers.get('x-ratelimit-remaining');
      if (res.status === 429 || remaining === '0') {
        return new RepoError('RATE_LIMITED', 'GitHub rate limit reached. Configure GITHUB_TOKEN or try again later.');
      }
      return new RepoError('FORBIDDEN', 'GitHub refused access to this repository.');
    }
    if (res.status === 401) return new RepoError('FORBIDDEN', 'The configured GitHub token is invalid or expired.');
    return new RepoError('UPSTREAM', `GitHub returned an unexpected error (${res.status}).`);
  };

  const base = `/repos/${ref.owner}/${ref.repo}`;
  const metaRes = await call(base);
  if (!metaRes.ok) throw explain(metaRes);
  const meta = (await metaRes.json()) as any;

  const notes: string[] = [];
  const defaultBranch: string = meta.default_branch || 'main';
  let branch = ref.branch || defaultBranch;

  let treeRes = await call(`${base}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  if (treeRes.status === 404 && branch !== defaultBranch) {
    notes.push(`Branch "${branch}" not found — used default branch "${defaultBranch}" instead.`);
    branch = defaultBranch;
    treeRes = await call(`${base}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  }
  if (!treeRes.ok) {
    // Empty repos return 409 — plan as greenfield rather than failing
    if (treeRes.status === 409) {
      notes.push('The repository is empty, so the plan is greenfield.');
      return {
        fullName: meta.full_name, description: meta.description ?? null, defaultBranch, branch,
        language: meta.language ?? null, topics: meta.topics ?? [], treeSummary: '', files: [], notes,
      };
    }
    throw explain(treeRes);
  }
  const treeJson = (await treeRes.json()) as any;
  if (treeJson.truncated) notes.push('The repository is very large; only part of the file tree was listed.');

  const blobs: Array<{ path: string; size?: number }> = (treeJson.tree ?? [])
    .filter((e: any) => e.type === 'blob' && typeof e.path === 'string')
    .map((e: any) => ({ path: e.path as string, size: e.size as number | undefined }));

  const visible = blobs
    .filter((e) => !IGNORED_DIR.test(e.path) && !IGNORED_FILE.test(e.path))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length || byCodePoint(a.path, b.path));
  if (visible.length > maxTreePaths) notes.push(`File list truncated to ${maxTreePaths} of ${visible.length} paths.`);
  const treeSummary = visible.slice(0, maxTreePaths).map((e) => e.path).join('\n');

  const wanted = selectKeyFiles(blobs, maxFiles, maxFileChars);
  const files: RepoFile[] = [];
  let total = 0;
  for (const path of wanted) {
    if (total >= maxTotalChars) {
      notes.push('Stopped reading files after reaching the size budget.');
      break;
    }
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const res = await call(`${base}/contents/${encoded}?ref=${encodeURIComponent(branch)}`, {
      Accept: 'application/vnd.github.raw+json',
    });
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) throw explain(res);
      continue; // a single unreadable file is not fatal
    }
    let content = await res.text();
    if (content.length > maxFileChars) {
      content = `${content.slice(0, maxFileChars)}\n…[truncated]`;
    }
    total += content.length;
    files.push({ path, content });
  }

  return {
    fullName: meta.full_name,
    description: meta.description ?? null,
    defaultBranch,
    branch,
    language: meta.language ?? null,
    topics: Array.isArray(meta.topics) ? meta.topics : [],
    treeSummary,
    files,
    notes,
  };
}

import { describe, it, expect } from 'vitest';
import { parseGithubUrl, selectKeyFiles, fetchRepoContext, RepoError } from '../src/planner/github';

describe('parseGithubUrl', () => {
  it.each([
    ['https://github.com/acme/widgets', 'acme', 'widgets'],
    ['https://github.com/acme/widgets/', 'acme', 'widgets'],
    ['https://github.com/acme/widgets.git', 'acme', 'widgets'],
    ['https://www.github.com/acme/widgets', 'acme', 'widgets'],
    ['https://GitHub.com/acme/widgets', 'acme', 'widgets'],
    ['  https://github.com/acme/widgets  ', 'acme', 'widgets'],
    ['git@github.com:acme/widgets.git', 'acme', 'widgets'],
    ['https://github.com/acme/my.repo_name-1', 'acme', 'my.repo_name-1'],
  ])('accepts %s', (url, owner, repo) => {
    expect(parseGithubUrl(url)).toMatchObject({ owner, repo });
  });

  it('reads a branch hint from /tree/<branch>', () => {
    expect(parseGithubUrl('https://github.com/acme/widgets/tree/develop/src')?.branch).toBe('develop');
    expect(parseGithubUrl('https://github.com/acme/widgets/issues/4')?.branch).toBeUndefined();
  });

  it.each([
    'http://github.com/acme/widgets', // not https
    'https://gitlab.com/acme/widgets',
    'https://github.com.evil.com/acme/widgets', // look-alike host
    'https://evilgithub.com/acme/widgets',
    'https://user:pass@github.com/acme/widgets', // credentials in URL
    'https://github.com:8443/acme/widgets',
    'https://github.com/acme', // no repo
    'https://github.com/',
    'https://github.com/acme/..',
    'https://github.com/-bad/widgets', // owner cannot start with a dash
    'https://github.com/acme/wid gets',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://169.254.169.254/latest/meta-data',
    'not a url',
    '',
    `https://github.com/acme/${'x'.repeat(400)}`,
  ])('rejects %s', (url) => {
    expect(parseGithubUrl(url)).toBeNull();
  });
});

describe('selectKeyFiles', () => {
  const tree = [
    { path: 'README.md', size: 100 },
    { path: 'package.json', size: 100 },
    { path: 'package-lock.json', size: 100 },
    { path: 'node_modules/foo/package.json', size: 100 },
    { path: 'dist/server.js', size: 100 },
    { path: 'logo.png', size: 100 },
    { path: 'prisma/schema.prisma', size: 100 },
    { path: 'src/server.ts', size: 100 },
    { path: 'src/components/Button.tsx', size: 100 },
    { path: 'web/package.json', size: 100 },
    { path: 'huge/openapi.json', size: 50_000_000 },
  ];

  it('ranks the README first and skips junk', () => {
    const picked = selectKeyFiles(tree, 10, 8000);
    expect(picked[0]).toBe('README.md');
    expect(picked).toContain('package.json');
    expect(picked).toContain('prisma/schema.prisma');
    expect(picked).toContain('src/server.ts');
    expect(picked).not.toContain('node_modules/foo/package.json');
    expect(picked).not.toContain('package-lock.json');
    expect(picked).not.toContain('dist/server.js');
    expect(picked).not.toContain('logo.png');
    expect(picked).not.toContain('src/components/Button.tsx');
  });

  it('skips enormous files and honours the cap', () => {
    expect(selectKeyFiles(tree, 10, 8000)).not.toContain('huge/openapi.json');
    expect(selectKeyFiles(tree, 2, 8000)).toHaveLength(2);
  });
});

// ─── fetchRepoContext with a fake GitHub ────────────────────────────────────

type Handler = (url: URL, init: RequestInit) => { status?: number; json?: unknown; text?: string; headers?: Record<string, string> };

function fakeFetch(handler: Handler) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = (async (input: any, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url: String(input), headers: (init.headers ?? {}) as Record<string, string> });
    const r = handler(url, init);
    return new Response(r.json !== undefined ? JSON.stringify(r.json) : r.text ?? '', {
      status: r.status ?? 200,
      headers: r.headers,
    });
  }) as typeof fetch;
  return { impl, calls };
}

const happyRepo: Handler = (url) => {
  if (url.pathname === '/repos/acme/widgets') {
    return { json: { full_name: 'acme/widgets', description: 'Widgets', default_branch: 'main', language: 'TypeScript', topics: ['ui'] } };
  }
  if (url.pathname === '/repos/acme/widgets/git/trees/main') {
    return {
      json: {
        truncated: false,
        tree: [
          { type: 'blob', path: 'README.md', size: 20 },
          { type: 'blob', path: 'package.json', size: 20 },
          { type: 'blob', path: 'node_modules/x/index.js', size: 20 },
          { type: 'tree', path: 'src' },
          { type: 'blob', path: 'src/server.ts', size: 20 },
        ],
      },
    };
  }
  if (url.pathname.startsWith('/repos/acme/widgets/contents/')) {
    return { text: `content of ${decodeURIComponent(url.pathname.split('/contents/')[1])}` };
  }
  return { status: 404, json: {} };
};

describe('fetchRepoContext', () => {
  it('reads metadata, a filtered tree and key files', async () => {
    const { impl } = fakeFetch(happyRepo);
    const ctx = await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: impl });
    expect(ctx.fullName).toBe('acme/widgets');
    expect(ctx.language).toBe('TypeScript');
    expect(ctx.treeSummary.split('\n')).toEqual(['README.md', 'package.json', 'src/server.ts']);
    expect(ctx.files.map((f) => f.path)).toEqual(['README.md', 'package.json', 'src/server.ts']);
    expect(ctx.files[0].content).toBe('content of README.md');
  });

  it('only ever calls api.github.com', async () => {
    const { impl, calls } = fakeFetch(happyRepo);
    await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: impl });
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(new URL(c.url).origin).toBe('https://api.github.com');
  });

  it('sends the token only when one is configured', async () => {
    const a = fakeFetch(happyRepo);
    await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: a.impl });
    expect(a.calls.every((c) => !('Authorization' in c.headers))).toBe(true);

    const b = fakeFetch(happyRepo);
    await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: b.impl, token: 'tok' });
    expect(b.calls.every((c) => c.headers.Authorization === 'Bearer tok')).toBe(true);
  });

  it('truncates long files', async () => {
    const { impl } = fakeFetch((url, init) =>
      url.pathname.includes('/contents/') ? { text: 'x'.repeat(50_000) } : happyRepo(url, init),
    );
    const ctx = await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: impl, maxFileChars: 100 });
    expect(ctx.files[0].content.length).toBeLessThan(200);
    expect(ctx.files[0].content).toContain('[truncated]');
  });

  it('stops reading files once the total budget is reached', async () => {
    const { impl } = fakeFetch((url, init) =>
      url.pathname.includes('/contents/') ? { text: 'x'.repeat(100) } : happyRepo(url, init),
    );
    const ctx = await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: impl, maxTotalChars: 150 });
    expect(ctx.files.length).toBe(2);
    expect(ctx.notes.join()).toMatch(/size budget/);
  });

  it('explains a 404 differently with and without a token', async () => {
    const { impl } = fakeFetch(() => ({ status: 404, json: {} }));
    await expect(fetchRepoContext({ owner: 'a', repo: 'b' }, { fetchImpl: impl })).rejects.toMatchObject({
      code: 'NOT_FOUND', message: expect.stringMatching(/GITHUB_TOKEN/),
    });
    await expect(fetchRepoContext({ owner: 'a', repo: 'b' }, { fetchImpl: impl, token: 't' })).rejects.toMatchObject({
      code: 'NOT_FOUND', message: expect.stringMatching(/cannot access/),
    });
  });

  it('maps rate limiting and other statuses to typed errors', async () => {
    const limited = fakeFetch(() => ({ status: 403, json: {}, headers: { 'x-ratelimit-remaining': '0' } }));
    await expect(fetchRepoContext({ owner: 'a', repo: 'b' }, { fetchImpl: limited.impl })).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    const forbidden = fakeFetch(() => ({ status: 403, json: {} }));
    await expect(fetchRepoContext({ owner: 'a', repo: 'b' }, { fetchImpl: forbidden.impl })).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const boom = fakeFetch(() => ({ status: 500, json: {} }));
    await expect(fetchRepoContext({ owner: 'a', repo: 'b' }, { fetchImpl: boom.impl })).rejects.toBeInstanceOf(RepoError);
  });

  it('turns a network failure into an UPSTREAM error', async () => {
    const impl = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    await expect(fetchRepoContext({ owner: 'a', repo: 'b' }, { fetchImpl: impl })).rejects.toMatchObject({ code: 'UPSTREAM' });
  });

  it('falls back to the default branch when the hinted branch is missing', async () => {
    const { impl } = fakeFetch((url, init) =>
      url.pathname.endsWith('/trees/ghost-branch') ? { status: 404, json: {} } : happyRepo(url, init),
    );
    const ctx = await fetchRepoContext({ owner: 'acme', repo: 'widgets', branch: 'ghost-branch' }, { fetchImpl: impl });
    expect(ctx.branch).toBe('main');
    expect(ctx.notes.join()).toMatch(/ghost-branch.*not found/);
  });

  it('treats an empty repository as greenfield instead of failing', async () => {
    const { impl } = fakeFetch((url, init) =>
      url.pathname.includes('/git/trees/') ? { status: 409, json: { message: 'Git Repository is empty.' } } : happyRepo(url, init),
    );
    const ctx = await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: impl });
    expect(ctx.files).toEqual([]);
    expect(ctx.notes.join()).toMatch(/empty/);
  });

  it('survives one unreadable file', async () => {
    const { impl } = fakeFetch((url, init) =>
      url.pathname.endsWith('/contents/package.json') ? { status: 404, json: {} } : happyRepo(url, init),
    );
    const ctx = await fetchRepoContext({ owner: 'acme', repo: 'widgets' }, { fetchImpl: impl });
    expect(ctx.files.map((f) => f.path)).toEqual(['README.md', 'src/server.ts']);
  });
});

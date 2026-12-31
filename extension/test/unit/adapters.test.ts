import { describe, expect, it } from 'vitest';
import { ChatGPTAdapter } from '@/adapters/chatgpt/ChatGPTAdapter';
import { ClaudeAdapter } from '@/adapters/claude/ClaudeAdapter';
import { sidebarConversations, watchUrl } from '@/adapters/common';

type Route = (
  url: URL,
  init: RequestInit,
) => { status: number; body?: unknown; headers?: Record<string, string> };

/** A `fetch` that answers from `route` and records what was asked. */
function fakeFetch(route: Route) {
  const calls: { path: string; headers: Record<string, string>; credentials?: string }[] = [];
  const impl = ((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({
      path: url.pathname + url.search,
      headers: init.headers as Record<string, string>,
      credentials: init.credentials,
    });
    const { status, body, headers } = route(url, init);
    return Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        ...(headers ? { headers } : {}),
      }),
    );
  }) as typeof fetch;
  return { impl, calls };
}

/** The few parts of `window` the adapters touch. */
function fakeWindow(opts: { path?: string; cookie?: string; links?: [string, string][] } = {}) {
  const location = { href: `https://example.test${opts.path ?? '/'}`, pathname: opts.path ?? '/' };
  const listeners = new Map<string, () => void>();
  let tick: (() => void) | null = null;
  const win = {
    location,
    document: {
      cookie: opts.cookie ?? '',
      documentElement: { classList: { contains: () => false }, getAttribute: () => null },
      querySelector: () => null,
      querySelectorAll: () =>
        (opts.links ?? []).map(([href, text]) => ({
          getAttribute: () => href,
          textContent: text,
        })),
    },
    setInterval: (fn: () => void) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  return {
    win: win as unknown as Window,
    location,
    tick: () => tick?.(),
    listeners,
  };
}

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';

describe('shared adapter mechanics', () => {
  it('reports a URL change once, and stops when asked', () => {
    const w = fakeWindow();
    const seen: string[] = [];
    const stop = watchUrl(w.win, 500, (url) => seen.push(url));
    w.tick();
    expect(seen).toEqual([]);
    w.location.href = 'https://example.test/c/1';
    w.tick();
    w.tick();
    expect(seen).toEqual(['https://example.test/c/1']);
    expect(w.listeners.has('popstate')).toBe(true);
    stop();
    expect(w.listeners.has('popstate')).toBe(false);
  });

  it('reads each conversation link in the sidebar once', () => {
    const w = fakeWindow({
      links: [
        [`/c/${ID_A}`, ' First '],
        [`/c/${ID_A}`, 'First again'],
        ['/c/not-an-id', 'Ignored'],
        [`/c/${ID_B}`, ''],
      ],
    });
    expect(sidebarConversations(w.win, 'a', /^\/c\/([0-9a-f-]{36})/)).toEqual([
      { id: ID_A, title: 'First', createdAt: 0, updatedAt: 0 },
      { id: ID_B, title: 'Untitled', createdAt: 0, updatedAt: 0 },
    ]);
  });
});

describe('ChatGPTAdapter', () => {
  const page = (n: number, total: number) => ({
    items: Array.from({ length: n }, (_, i) => ({
      id: `c${i}`,
      title: `Chat ${i}`,
      create_time: 1,
      update_time: 2,
    })),
    total,
  });

  it('reads the token once, sends it as a bearer header and lists one page per call', async () => {
    const f = fakeFetch((url) => {
      if (url.pathname === '/api/auth/session') return { status: 200, body: { accessToken: 'T' } };
      return {
        status: 200,
        body: url.searchParams.get('offset') === '0' ? page(50, 60) : page(10, 60),
      };
    });
    const adapter = new ChatGPTAdapter(fakeWindow().win, f.impl);
    const first = await adapter.listConversations();
    expect(first.ok && first.value.items).toHaveLength(50);
    expect(first.ok && first.value.next).toBe('50');
    const second = await adapter.listConversations('50');
    expect(second.ok && second.value.items).toHaveLength(10);
    expect(second.ok && second.value.next).toBeNull();
    expect(f.calls.map((c) => c.path)).toEqual([
      '/api/auth/session',
      '/backend-api/conversations?offset=0&limit=50&order=updated',
      '/backend-api/conversations?offset=50&limit=50&order=updated',
    ]);
    expect(f.calls[0]?.headers['authorization']).toBeUndefined();
    expect(f.calls[1]?.headers['authorization']).toBe('Bearer T');
    expect(f.calls.every((c) => c.credentials === 'include')).toBe(true);
  });

  it('goes on past a full page when the site gives no total', async () => {
    const f = fakeFetch((url) =>
      url.pathname === '/api/auth/session'
        ? { status: 200, body: { accessToken: 'T' } }
        : { status: 200, body: { items: page(50, 0).items } },
    );
    const result = await new ChatGPTAdapter(fakeWindow().win, f.impl).listConversations('1000');
    expect(result.ok && result.value.next).toBe('1050');
  });

  it('tells apart a rejected session, a missing chat, a request to slow down and a failing site', async () => {
    const answer = (status: number, headers?: Record<string, string>) =>
      new ChatGPTAdapter(
        fakeWindow().win,
        fakeFetch((url) =>
          url.pathname === '/api/auth/session'
            ? { status: 200, body: { accessToken: 'T' } }
            : { status, ...(headers ? { headers } : {}) },
        ).impl,
      ).getConversation(ID_A);
    expect(await answer(401)).toMatchObject({ ok: false, error: { code: 'unauthenticated' } });
    expect(await answer(404)).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(await answer(400)).toMatchObject({ ok: false, error: { code: 'needs-update' } });
    expect(await answer(500)).toMatchObject({ ok: false, error: { code: 'server-error' } });
    const limited = await answer(429);
    expect(limited).toMatchObject({ ok: false, error: { code: 'rate-limited' } });
    expect(!limited.ok && limited.error.retryAfterMs).toBeUndefined();
    expect(await answer(429, { 'retry-after': '30' })).toMatchObject({
      ok: false,
      error: { code: 'rate-limited', retryAfterMs: 30_000 },
    });
  });

  it('reports a session request that was told to slow down as that, not as logged out', async () => {
    const adapter = new ChatGPTAdapter(fakeWindow().win, fakeFetch(() => ({ status: 429 })).impl);
    expect(await adapter.getConversation(ID_A)).toMatchObject({
      ok: false,
      error: { code: 'rate-limited' },
    });
  });

  it('falls back to the sidebar, as a partial list, when the API fails', async () => {
    const w = fakeWindow({ links: [[`/c/${ID_A}`, 'From the sidebar']] });
    const adapter = new ChatGPTAdapter(w.win, fakeFetch(() => ({ status: 500 })).impl);
    const result = await adapter.listConversations();
    expect(result).toEqual({
      ok: true,
      value: {
        items: [{ id: ID_A, title: 'From the sidebar', createdAt: 0, updatedAt: 0 }],
        next: null,
        partial: true,
      },
    });
  });

  it('does not fall back to the sidebar when told to slow down, or for a later page', async () => {
    const w = fakeWindow({ links: [[`/c/${ID_A}`, 'From the sidebar']] });
    const limited = new ChatGPTAdapter(w.win, fakeFetch(() => ({ status: 429 })).impl);
    expect(await limited.listConversations()).toMatchObject({
      ok: false,
      error: { code: 'rate-limited' },
    });
    const failing = new ChatGPTAdapter(w.win, fakeFetch(() => ({ status: 500 })).impl);
    expect(await failing.listConversations('50')).toMatchObject({
      ok: false,
      error: { code: 'server-error' },
    });
  });

  it('reads the open conversation from the address', () => {
    expect(
      new ChatGPTAdapter(fakeWindow({ path: `/c/${ID_A}` }).win).getCurrentConversationId(),
    ).toBe(ID_A);
    expect(new ChatGPTAdapter(fakeWindow({ path: '/' }).win).getCurrentConversationId()).toBeNull();
  });

  it('treats a request that never answers as a network failure', async () => {
    const failing = (() => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch;
    const result = await new ChatGPTAdapter(fakeWindow().win, failing).getConversation(ID_A);
    expect(result).toMatchObject({ ok: false, error: { code: 'network' } });
  });
});

describe('ClaudeAdapter', () => {
  const orgs = [
    { uuid: 'org-first', name: 'A', capabilities: ['chat'] },
    { uuid: 'org-active', name: 'B', capabilities: ['chat'] },
  ];

  it('uses the organisation named by the cookie and sends the web client header', async () => {
    const f = fakeFetch((url) =>
      url.pathname === '/api/organizations'
        ? { status: 200, body: orgs }
        : {
            status: 200,
            body: [
              { uuid: ID_A, name: 'Hello', created_at: '2026-01-01', updated_at: '2026-01-02' },
            ],
          },
    );
    const w = fakeWindow({ cookie: 'x=1; lastActiveOrg=org-active' });
    const result = await new ClaudeAdapter(w.win, f.impl).listConversations();
    expect(result.ok && result.value.next).toBeNull();
    expect(result.ok && result.value.items.map((i) => i.title)).toEqual(['Hello']);
    expect(f.calls[1]?.path).toBe(
      '/api/organizations/org-active/chat_conversations?limit=50&offset=0',
    );
    expect(f.calls[1]?.headers['anthropic-client-platform']).toBe('web_claude_ai');
    expect(f.calls.every((c) => c.credentials === 'include')).toBe(true);
  });

  it('falls back to the first chat-capable organisation without the cookie', async () => {
    const f = fakeFetch((url) =>
      url.pathname === '/api/organizations'
        ? { status: 200, body: orgs }
        : { status: 200, body: [] },
    );
    await new ClaudeAdapter(fakeWindow().win, f.impl).listConversations();
    expect(f.calls[1]?.path).toContain('/api/organizations/org-first/');
  });

  it('maps a rejected session to unauthenticated', async () => {
    const adapter = new ClaudeAdapter(fakeWindow().win, fakeFetch(() => ({ status: 403 })).impl);
    expect(await adapter.getConversation(ID_A)).toMatchObject({
      ok: false,
      error: { code: 'unauthenticated' },
    });
  });
});

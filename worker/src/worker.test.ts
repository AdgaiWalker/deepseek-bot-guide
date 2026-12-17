import assert from 'node:assert/strict';
import test from 'node:test';
import {createStudioApp} from './app.ts';
import type {AtomicMutationFiles, MutationResult, RepoGateway, RepoStateSnapshot} from './github.ts';
import {sealSession, unsealSession} from './session.ts';

const TEST_SECRET = 'test-secret-for-aes-256-gcm-32-bytes-long!';

function makeMockGateway(opts?: {canPush?: boolean; login?: string}) {
  const calls: Array<{canPush: boolean; plan: AtomicMutationFiles}> = [];
  const state: RepoStateSnapshot = {
    headSha: 'abc1234',
    tree: {
      id: 'goodloop',
      parentId: null,
      children: [
        {id: 'home', title: 'DIYBOT 工作手册', kind: 'home', route: '/'},
        {
          id: 'prompt-handbook',
          title: 'Prompt 手册',
          kind: 'section',
          children: [
            {id: 'beginner', title: '入门', kind: 'group', pages: [{doc: 'first-task'}]},
          ],
        },
        {id: 'tools', title: '工具', kind: 'section', pages: [{doc: 'tools'}]},
      ],
    },
    streams: {
      version: 1,
      streams: [
        {
          id: 'iwalk',
          name: 'Walker · Dora',
          origin: 'https://www.iwalk.pro',
          manifestUrl: 'https://www.iwalk.pro/.well-known/river.json',
          postUrlTemplate: 'https://www.iwalk.pro/posts/{slug}',
        },
      ],
    },
    docs: [
      {docId: 'first-task', ext: '.mdx', title: '首课', hasMdxComponents: true},
      {docId: 'tools', ext: '.md', title: '工具', hasMdxComponents: false},
    ],
    recentRuns: [],
  };

  const gateway: RepoGateway = {
    async getUserAndPermissions() {
      return {login: opts?.login ?? 'AdgaiWalker', avatarUrl: '', canPush: opts?.canPush ?? true};
    },
    async getRepoState() {
      return structuredClone(state);
    },
    async getDoc(_t, docId) {
      if (docId === 'first-task') {
        return {
          docId,
          ext: '.mdx',
          raw: '# 首课\n\n## Assign {/* #assign */}\n## Review {/* #review */}\n## Tools {/* #tools */}\n## Transfer {/* #transfer */}\n',
          sha: 's1',
          hasMdxComponents: true,
        };
      }
      return null;
    },
    async commitOrPr(_token, canPush, _login, plan): Promise<MutationResult> {
      calls.push({canPush, plan});
      if (canPush) {
        return {mode: 'commit', commitSha: 'deadbeef', checksUrl: 'https://github.com/o/r/actions'};
      }
      return {
        mode: 'pr',
        commitSha: 'deadbeef',
        prUrl: 'https://github.com/o/r/pull/42',
        checksUrl: 'https://github.com/o/r/actions',
      };
    },
  };
  return {gateway, calls};
}

test('session: AES-256-GCM 密封/解封、篡改拒绝与过期失效', async () => {
  const token = await sealSession(
    {login: 'dora', avatarUrl: '', accessToken: 'gho_xxx', canPush: true},
    TEST_SECRET,
    60,
  );
  const ok = await unsealSession(token, TEST_SECRET);
  assert.equal(ok?.login, 'dora');
  assert.equal(ok?.canPush, true);

  // Tampered token rejected
  assert.equal(await unsealSession(`${token}x`, TEST_SECRET), null);
  // Wrong secret rejected
  assert.equal(await unsealSession(token, 'wrong-secret'), null);
  // Expired token rejected
  assert.equal(await unsealSession(token, TEST_SECRET, ok!.exp + 1), null);
});

test('worker: confirm 门禁、MDX 语法预检、受保护锚点拦截与双轨 Commit/PR', async () => {
  const {gateway, calls} = makeMockGateway({canPush: true});
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET, STUDIO_ORIGIN: 'https://studio.goodloop.si'},
  });

  const maintainerToken = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 't1', canPush: true},
    TEST_SECRET,
  );
  const guestToken = await sealSession(
    {login: 'alice', avatarUrl: '', accessToken: 't2', canPush: false},
    TEST_SECRET,
  );

  // 1. Unauthenticated rejected 401
  const r401 = await app.request('/api/repo/state');
  assert.equal(r401.status, 401);

  // 2. Missing confirm rejected 400
  const r400 = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${maintainerToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({action: 'save_doc', docId: 'tools', content: '# 工具'}),
  });
  assert.equal(r400.status, 400);

  // 3. Broken MDX rejected 400
  const rMdx = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${maintainerToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'save_doc',
      docId: 'first-task',
      ext: '.mdx',
      content: '# 首课\n\n<CopyPrompt name="broken"\n',
    }),
  });
  assert.equal(rMdx.status, 400);
  assert.equal(((await rMdx.json()) as {code: string}).code, 'mdx-syntax-error');

  // 4. Missing protected anchor (#assign) rejected 400
  const rAnchor = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${maintainerToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'save_doc',
      docId: 'first-task',
      ext: '.mdx',
      content: '# 首课\n\n## Review {/* #review */}\n',
    }),
  });
  assert.equal(rAnchor.status, 400);
  assert.equal(((await rAnchor.json()) as {code: string}).code, 'protected-anchor-missing');

  // 5. Maintainer valid ingest -> commit mode (.md only, multi-H1 demoted)
  const rCommit = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${maintainerToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'ingest_stream_item',
      streamId: 'iwalk',
      slug: 'bot',
      title: '个人 BOT 技术栈',
      groupId: 'tools',
      streamOrigin: 'https://www.iwalk.pro',
      format: 'gfm',
      rawContent: '# 1、底座\n\n正文内容。',
    }),
  });
  assert.equal(rCommit.status, 200);
  const commitBody = (await rCommit.json()) as {mode: string; compiled: {stats: {demotedHeadings: number}}};
  assert.equal(commitBody.mode, 'commit');
  assert.equal(commitBody.compiled.stats.demotedHeadings, 1);
  assert.equal(calls[0]?.plan.upsert[0]?.path, 'docs/bot.md');

  // 6. External non-collaborator (canPush: false) -> Fail-Closed 403 across all endpoints
  for (const [method, path, body] of [
    ['GET', '/api/auth/me', undefined],
    ['GET', '/api/repo/state', undefined],
    ['POST', '/api/streams/scan', JSON.stringify({})],
    ['POST', '/api/streams/preview', JSON.stringify({url: 'https://www.iwalk.pro/posts/bot/portable.md'})],
    ['POST', '/api/repo/mutate', JSON.stringify({confirm: true, action: 'save_doc', docId: 'tools', ext: '.md', content: '# 工具'})],
  ] as const) {
    const denied = await app.request(path, {
      method,
      headers: {
        Authorization: `Bearer ${guestToken}`,
        ...(body ? {'Content-Type': 'application/json'} : {}),
      },
      ...(body ? {body} : {}),
    });
    assert.equal(denied.status, 403, `${method} ${path} must reject canPush=false with 403`);
    assert.equal(((await denied.json()) as {code: string}).code, 'forbidden');
  }
});

test('worker: /api/streams/scan 严格拦截 SSRF 内网地址', async () => {
  const {gateway} = makeMockGateway();
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET},
  });
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 't1', canPush: true},
    TEST_SECRET,
  );
  const res = await app.request('/api/streams/scan', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({manifestUrls: ['https://127.0.0.1/.well-known/river.json', 'http://169.254.169.254/latest']}),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as {errors: Array<{error: string}>};
  assert.equal(data.errors.length, 2);
  assert(data.errors[0]!.error.includes('ssrf-'));
  assert(data.errors[1]!.error.includes('ssrf-'));
});

test('worker: ingest 持久化 sourceSha256，后续 scan 准确识别上游更新；preview 代理拦截 SSRF；支持 JSON Feed 1.1', async () => {
  const {gateway, calls} = makeMockGateway();
  let latestTree: Record<string, unknown> | null = null;
  const origGetState = gateway.getRepoState.bind(gateway);
  gateway.getRepoState = async token => {
    const base = await origGetState(token);
    return latestTree ? {...base, tree: latestTree} : base;
  };

  let remoteSha = 'sha256:' + 'a'.repeat(64);
  const mockFetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://www.iwalk.pro/.well-known/river.json') {
      return new Response(
        JSON.stringify({
          contract: 'stream-river/v1',
          role: 'stream',
          stream: {
            id: 'iwalk',
            name: 'Walker · Dora',
            origin: 'https://www.iwalk.pro',
            manifestUrl: 'https://www.iwalk.pro/.well-known/river.json',
            postUrlTemplate: 'https://www.iwalk.pro/posts/{slug}',
          },
          items: [
            {
              slug: 'bot',
              title: '个人 BOT 技术栈',
              summary: 's',
              url: 'https://www.iwalk.pro/posts/bot',
              rawMdUrl: 'https://www.iwalk.pro/posts/bot/index.md',
              contentUrl: 'https://www.iwalk.pro/posts/bot/portable.md',
              contentFormat: 'portable-markdown/v1',
              contentSha256: remoteSha,
              sha256: remoteSha,
              lang: 'zh-CN',
              date: '2026-12-01',
              updated: '2026-12-15',
              tags: [],
              citable: true,
            },
          ],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url === 'https://alice.example.com/feed.json') {
      return new Response(
        JSON.stringify({
          version: 'https://jsonfeed.org/version/1.1',
          title: 'Alice Notes',
          items: [
            {
              id: 'https://alice.example.com/blog/hello',
              url: 'https://alice.example.com/blog/hello',
              title: 'Hello River',
              content_text: 'Line 1\nLine 2',
              date_published: '2026-12-15T00:00:00Z',
            },
          ],
        }),
        {status: 200, headers: {'Content-Type': 'application/feed+json'}},
      );
    }
    if (url === 'https://www.iwalk.pro/posts/bot/portable.md') {
      return new Response('# 1、底座\n第一行\n第二行', {status: 200, headers: {'Content-Type': 'text/markdown'}});
    }
    return new Response('not found', {status: 404});
  }) as typeof fetch;

  const app = createStudioApp({
    gateway,
    fetchImpl: mockFetch,
    envOverride: {SESSION_SECRET: TEST_SECRET},
  });
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 't1', canPush: true},
    TEST_SECRET,
  );

  // 1. Ingest writes sourceSha256 into goodloop-tree.json
  const rIngest = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'ingest_stream_item',
      streamId: 'iwalk',
      slug: 'bot',
      title: '个人 BOT 技术栈',
      groupId: 'tools',
      streamOrigin: 'https://www.iwalk.pro',
      format: 'portable-markdown/v1',
      sourceSha256: remoteSha,
      rawContent: '正文 v1',
    }),
  });
  assert.equal(rIngest.status, 200);
  const treeUpsert = calls[0]?.plan.upsert.find(u => u.path === 'content/goodloop-tree.json');
  assert(treeUpsert);
  latestTree = JSON.parse(treeUpsert.content) as Record<string, unknown>;
  assert(treeUpsert.content.includes(remoteSha));

  // 2. Scan with same SHA -> 0 updates
  const rScanSame = await app.request('/api/streams/scan', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({}),
  });
  assert.equal(rScanSame.status, 200);
  const sameData = (await rScanSame.json()) as {updatedItems: unknown[]};
  assert.equal(sameData.updatedItems.length, 0);

  // 3. Scan after upstream SHA changes -> detects updatedItems[0]
  remoteSha = 'sha256:' + 'b'.repeat(64);
  const rScanUpdated = await app.request('/api/streams/scan', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({}),
  });
  assert.equal(rScanUpdated.status, 200);
  const updatedData = (await rScanUpdated.json()) as {updatedItems: Array<{update: {doc: string; groupId: string}}>};
  assert.equal(updatedData.updatedItems.length, 1);
  assert.equal(updatedData.updatedItems[0]?.update.doc, 'bot');
  assert.equal(updatedData.updatedItems[0]?.update.groupId, 'tools');

  // 4. Preview proxy: allows public HTTPS, rejects loopback SSRF
  const rPrevOk = await app.request('/api/streams/preview', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({url: 'https://www.iwalk.pro/posts/bot/portable.md'}),
  });
  assert.equal(rPrevOk.status, 200);
  assert(((await rPrevOk.json()) as {content: string}).content.includes('第一行'));

  const rPrevSsrf = await app.request('/api/streams/preview', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({url: 'https://127.0.0.1/secret.md'}),
  });
  assert.equal(rPrevSsrf.status, 400);

  // 5. JSON Feed 1.1 adaptation
  const rJsonFeed = await app.request('/api/streams/scan', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({manifestUrls: ['https://alice.example.com/feed.json']}),
  });
  assert.equal(rJsonFeed.status, 200);
  const jfData = (await rJsonFeed.json()) as {newItems: Array<{item: {slug: string; title: string}}>};
  assert.equal(jfData.newItems.length, 1);
  assert.equal(jfData.newItems[0]?.item.title, 'Hello River');
});

test('worker: 跨站 iframe 一次性登录握手 /api/auth/poll 严守一次消费与格式校验', async () => {
  const {gateway} = makeMockGateway();
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET, DEV_AUTH_ENABLED: 'true'},
  });

  const badPoll = await app.request('/api/auth/poll?handshake=short');
  assert.equal(badPoll.status, 400);

  const handshake = 'a'.repeat(64);
  const pendingBefore = await app.request(`/api/auth/poll?handshake=${handshake}`);
  assert.equal(pendingBefore.status, 200);
  assert.equal(((await pendingBefore.json()) as {status: string}).status, 'pending');

  const loginRes = await app.request(`/api/auth/login?handshake=${handshake}`);
  assert.equal(loginRes.status, 200);

  const readyPoll = await app.request(`/api/auth/poll?handshake=${handshake}`);
  assert.equal(readyPoll.status, 200);
  assert.equal(readyPoll.headers.get('cache-control'), 'no-store');
  const readyJson = (await readyPoll.json()) as {status: string; token?: string};
  assert.equal(readyJson.status, 'ready');
  assert(typeof readyJson.token === 'string' && readyJson.token.length > 20);

  // 严格一次消费，防重放
  const replayPoll = await app.request(`/api/auth/poll?handshake=${handshake}`);
  assert.equal(replayPoll.status, 200);
  assert.equal(((await replayPoll.json()) as {status: string}).status, 'pending');
});

test('worker: 非仓库协作者 OAuth 回调直接 403 拒签发会话，并通过 /api/auth/poll 返回 denied', async () => {
  const {gateway} = makeMockGateway();
  gateway.getUserAndPermissions = async () => ({login: 'stranger', avatarUrl: '', canPush: false});
  const mockFetch = (async () =>
    new Response(JSON.stringify({access_token: 'stranger-token'}), {
      status: 200,
      headers: {'Content-Type': 'application/json'},
    })) as typeof fetch;

  const app = createStudioApp({
    gateway,
    fetchImpl: mockFetch,
    envOverride: {
      SESSION_SECRET: TEST_SECRET,
      GITHUB_CLIENT_ID: 'cid',
      GITHUB_CLIENT_SECRET: 'csec',
    },
  });

  const handshake = 'b'.repeat(64);
  const cb = await app.request('/api/auth/callback?code=abc&state=st1', {
    headers: {Cookie: `gl_oauth_state=st1; gl_oauth_handshake=${handshake}`},
  });
  assert.equal(cb.status, 403);
  const html = await cb.text();
  assert(html.includes('@stranger'));
  assert(html.includes('studio:auth-denied'));
  assert(!html.includes('studio:auth-complete'));

  const poll = await app.request(`/api/auth/poll?handshake=${handshake}`);
  assert.equal(poll.status, 200);
  const pollJson = (await poll.json()) as {status: string; message?: string};
  assert.equal(pollJson.status, 'denied');
  assert(pollJson.message?.includes('@stranger'));

  // 一次消费后清空
  const poll2 = await app.request(`/api/auth/poll?handshake=${handshake}`);
  assert.equal(((await poll2.json()) as {status: string}).status, 'pending');
});

test('worker: 共创准入开关默认仅站长可用，开启后允许协作者，关闭后协作者会话即时失效', async () => {
  const {gateway} = makeMockGateway({canPush: true, login: 'AdgaiWalker'});
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET, DEV_AUTH_ENABLED: 'true', GITHUB_REPO_OWNER: 'AdgaiWalker'},
  });

  const ownerToken = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 'owner-tok', canPush: true},
    TEST_SECRET,
  );
  const collabToken = await sealSession(
    {login: 'alice', avatarUrl: '', accessToken: 'collab-tok', canPush: true},
    TEST_SECRET,
  );

  // 1. 默认 owner_only：站长可用且 isOwner=true，协作者即使 canPush=true 也被 403 拦截
  const rOwnerMe = await app.request('/api/auth/me', {headers: {Authorization: `Bearer ${ownerToken}`}});
  assert.equal(rOwnerMe.status, 200);
  const ownerMe = (await rOwnerMe.json()) as {isOwner: boolean; accessMode: string};
  assert.equal(ownerMe.isOwner, true);
  assert.equal(ownerMe.accessMode, 'owner_only');

  const rCollabBlocked = await app.request('/api/auth/me', {headers: {Authorization: `Bearer ${collabToken}`}});
  assert.equal(rCollabBlocked.status, 403);
  assert(((await rCollabBlocked.json()) as {message: string}).message.includes('仅站长模式'));

  // 2. 站长一键开启 collaborators 模式
  const rOpen = await app.request('/api/admin/access-policy', {
    method: 'POST',
    headers: {Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({mode: 'collaborators'}),
  });
  assert.equal(rOpen.status, 200);
  assert.equal(((await rOpen.json()) as {mode: string}).mode, 'collaborators');

  // 3. 协作者立刻可以访问，但无权操作开关
  const rCollabOk = await app.request('/api/auth/me', {headers: {Authorization: `Bearer ${collabToken}`}});
  assert.equal(rCollabOk.status, 200);
  const collabMe = (await rCollabOk.json()) as {isOwner: boolean; accessMode: string};
  assert.equal(collabMe.isOwner, false);
  assert.equal(collabMe.accessMode, 'collaborators');

  const rCollabToggle = await app.request('/api/admin/access-policy', {
    method: 'POST',
    headers: {Authorization: `Bearer ${collabToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({mode: 'owner_only'}),
  });
  assert.equal(rCollabToggle.status, 403);

  // 4. 站长一键锁回 owner_only -> 协作者现有会话立刻失效（403）
  const rLock = await app.request('/api/admin/access-policy', {
    method: 'POST',
    headers: {Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({mode: 'owner_only'}),
  });
  assert.equal(rLock.status, 200);

  const rCollabRevoked = await app.request('/api/repo/state', {headers: {Authorization: `Bearer ${collabToken}`}});
  assert.equal(rCollabRevoked.status, 403);
});

test('worker: create_doc 与首次 ingest_stream_item 自动写入 addedAt，二次更新水流保留原 addedAt', async () => {
  const {gateway, calls} = makeMockGateway({canPush: true, login: 'AdgaiWalker'});
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET, DEV_AUTH_ENABLED: 'true', GITHUB_REPO_OWNER: 'AdgaiWalker'},
  });
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 'owner-tok', canPush: true},
    TEST_SECRET,
  );

  // 1. create_doc 自动写入 addedAt
  const rCreate = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'create_doc',
      docId: 'fresh-note',
      title: '新笔记',
      groupId: 'tools',
      content: '---\ntitle: 新笔记\n---\n\n# 新笔记\n\n内容。\n',
    }),
  });
  assert.equal(rCreate.status, 200);
  const treeAfterCreate = JSON.parse(
    calls.at(-1)!.plan.upsert.find(f => f.path === 'content/goodloop-tree.json')!.content,
  ) as {children: Array<{id: string; pages?: Array<{doc: string; addedAt?: string}>}>};
  const createdPage = treeAfterCreate.children.find(n => n.id === 'tools')?.pages?.find(p => p.doc === 'fresh-note');
  assert.match(createdPage?.addedAt ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);

  // 2. 首次 ingest_stream_item 自动写入 addedAt
  const rIngest = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'ingest_stream_item',
      streamId: 'iwalk',
      slug: 'stream-note',
      docId: 'stream-note',
      title: '水流新文',
      groupId: 'tools',
      streamOrigin: 'https://www.iwalk.pro',
      format: 'portable-markdown/v1',
      rawContent: '# 水流新文\n\n第一版。\n',
    }),
  });
  assert.equal(rIngest.status, 200);
  const treeAfterIngest = JSON.parse(
    calls.at(-1)!.plan.upsert.find(f => f.path === 'content/goodloop-tree.json')!.content,
  ) as {children: Array<{id: string; pages?: Array<{doc: string; addedAt?: string}>}>};
  const ingestedPage = treeAfterIngest.children.find(n => n.id === 'tools')?.pages?.find(p => p.doc === 'stream-note');
  assert.match(ingestedPage?.addedAt ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);

  // 3. 修改已存在页面时保留原有 addedAt
  const fixedDate = '2026-12-10';
  const origGetRepoState = gateway.getRepoState.bind(gateway);
  gateway.getRepoState = async tok => {
    const st = await origGetRepoState(tok);
    const toolsNode = (st.tree.children as Array<{id: string; pages?: Array<{doc: string; source?: string; addedAt?: string}>}>).find(
      n => n.id === 'tools',
    );
    toolsNode?.pages?.push({doc: 'existing-stream', source: 'iwalk:existing-stream', addedAt: fixedDate});
    return st;
  };
  const rUpdate = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'ingest_stream_item',
      streamId: 'iwalk',
      slug: 'existing-stream',
      docId: 'existing-stream',
      title: '旧文更新',
      groupId: 'tools',
      streamOrigin: 'https://www.iwalk.pro',
      format: 'portable-markdown/v1',
      rawContent: '# 旧文更新\n\n第二版。\n',
    }),
  });
  assert.equal(rUpdate.status, 200);
  const treeAfterUpdate = JSON.parse(
    calls.at(-1)!.plan.upsert.find(f => f.path === 'content/goodloop-tree.json')!.content,
  ) as {children: Array<{id: string; pages?: Array<{doc: string; addedAt?: string}>}>};
  const updatedPage = treeAfterUpdate.children.find(n => n.id === 'tools')?.pages?.find(p => p.doc === 'existing-stream');
  assert.equal(updatedPage?.addedAt, fixedDate);
});

test('worker: 并发 baseSha 冲突拦截(409)、create_doc 防重名(409)、delete_doc 级联清理 i18n 与 MDX 缺失 import 拦截', async () => {
  const {gateway, calls} = makeMockGateway({canPush: true, login: 'AdgaiWalker'});
  const origGetRepoState = gateway.getRepoState.bind(gateway);
  gateway.getRepoState = async tok => {
    const st = await origGetRepoState(tok);
    const toolsSection = (st.tree.children as Array<{id: string; pages?: Array<{doc: string}>}>).find(
      n => n.id === 'tools',
    );
    toolsSection?.pages?.push({doc: 'extra-tool'});
    st.docs.push({docId: 'extra-tool', ext: '.md', title: '附加工具', hasMdxComponents: false});
    return {
      ...st,
      i18nDocPaths: {
        'extra-tool': ['i18n/en/docusaurus-plugin-content-docs/current/extra-tool.md'],
      },
    };
  };
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET, DEV_AUTH_ENABLED: 'true', GITHUB_REPO_OWNER: 'AdgaiWalker'},
  });
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 'owner-tok', canPush: true},
    TEST_SECRET,
  );

  // 1. baseSha 不一致 -> 409 sha-conflict（覆盖 save_doc、update_streams、ingest_stream_item）
  for (const conflictPayload of [
    {
      confirm: true,
      action: 'save_doc',
      docId: 'tools',
      ext: '.md',
      baseSha: 'stale-sha-000',
      content: '# 工具\n',
    },
    {
      confirm: true,
      action: 'update_streams',
      baseSha: 'stale-sha-000',
      streams: {version: 1, streams: []},
    },
    {
      confirm: true,
      action: 'ingest_stream_item',
      baseSha: 'stale-sha-000',
      streamId: 'iwalk',
      slug: 'bot',
      title: '测试',
      groupId: 'tools',
      streamOrigin: 'https://www.iwalk.pro',
      rawContent: '正文',
    },
  ]) {
    const rConflict = await app.request('/api/repo/mutate', {
      method: 'POST',
      headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
      body: JSON.stringify(conflictPayload),
    });
    assert.equal(rConflict.status, 409, `${conflictPayload.action} 应拦截过期 baseSha`);
    const conflictJson = (await rConflict.json()) as {code: string; headSha: string};
    assert.equal(conflictJson.code, 'sha-conflict');
    assert.equal(conflictJson.headSha, 'abc1234');
  }

  // 2. create_doc 重名 -> 409 doc-already-exists
  const rDup = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'create_doc',
      docId: 'tools',
      title: '重复工具',
      groupId: 'tools',
      baseSha: 'abc1234',
    }),
  });
  assert.equal(rDup.status, 409);
  assert.equal(((await rDup.json()) as {code: string}).code, 'doc-already-exists');

  // 3. save_doc .mdx 缺少 JSX import -> 400 mdx-syntax-error
  const rMissingImport = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'save_doc',
      docId: 'first-task',
      ext: '.mdx',
      baseSha: 'abc1234',
      content: '# 首课\n\n<CopyPage>\n正文\n</CopyPage>\n',
    }),
  });
  assert.equal(rMissingImport.status, 400);
  const importJson = (await rMissingImport.json()) as {code: string; errors: Array<{message: string}>};
  assert.equal(importJson.code, 'mdx-syntax-error');
  assert(importJson.errors.some(e => e.message.includes('缺少组件导入：CopyPage')));

  // 4. delete_doc(deleteFile: true) 级联删除 docs/ 与 i18n/ 副本
  const rDel = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'delete_doc',
      docId: 'extra-tool',
      deleteFile: true,
      baseSha: 'abc1234',
    }),
  });
  assert.equal(rDel.status, 200);
  const removed = calls.at(-1)?.plan.remove ?? [];
  assert(removed.includes('docs/extra-tool.md'));
  assert(removed.includes('i18n/en/docusaurus-plugin-content-docs/current/extra-tool.md'));
});

test('worker: /api/repo/upload-image 校验图片 MIME 并以 base64 提交到 static/img/uploads/', async () => {
  const {gateway, calls} = makeMockGateway({canPush: true, login: 'AdgaiWalker'});
  const app = createStudioApp({
    gateway,
    envOverride: {SESSION_SECRET: TEST_SECRET, DEV_AUTH_ENABLED: 'true', GITHUB_REPO_OWNER: 'AdgaiWalker'},
  });
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 'owner-tok', canPush: true},
    TEST_SECRET,
  );

  // 非法 MIME 拒绝
  const rBad = await app.request('/api/repo/upload-image', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({mimeType: 'application/pdf', base64: 'AAAA'}),
  });
  assert.equal(rBad.status, 400);

  // 合法 PNG 成功提交 base64
  const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const rOk = await app.request('/api/repo/upload-image', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({mimeType: 'image/png', base64: tinyPng}),
  });
  assert.equal(rOk.status, 200);
  const data = (await rOk.json()) as {url: string; path: string};
  assert.match(data.url, /^\/img\/uploads\/\d{6}\/\d+-[a-z0-9]+\.png$/);
  assert.match(data.path, /^static\/img\/uploads\//);
  assert.equal(calls.at(-1)?.plan.upsert[0]?.encoding, 'base64');
  assert.equal(calls.at(-1)?.plan.upsert[0]?.content, tinyPng);
});

test('worker: 真实反例 #3 回归 — CAS expectedBaseSha 透传且 GitHub 422 冲突时严禁静默覆盖', async () => {
  const {GitHubRepoGateway} = await import('./github.ts');
  let patchAttempts = 0;
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    if (url.includes('/git/commits/') && method === 'GET') {
      return Response.json({tree: {sha: 'tree-1'}});
    }
    if (url.includes('/git/blobs') && method === 'POST') return Response.json({sha: 'blob-1'});
    if (url.includes('/git/trees') && method === 'POST') return Response.json({sha: 'tree-2'});
    if (url.includes('/git/commits') && method === 'POST') return Response.json({sha: 'commit-2'});
    if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
      patchAttempts += 1;
      return new Response('Update is not a fast forward', {status: 422});
    }
    if (url.includes('/git/ref/heads/main') && method === 'GET') {
      return Response.json({object: {sha: 'sha-base-1'}});
    }
    return new Response('not found', {status: 404});
  }) as typeof fetch;

  const gw = new GitHubRepoGateway({
    owner: 'AdgaiWalker',
    repo: 'make-ai-work-for-you',
    branch: 'main',
    fetchImpl: mockFetch,
  });
  const app = createStudioApp({
    gateway: gw,
    envOverride: {SESSION_SECRET: TEST_SECRET, STUDIO_ORIGIN: 'https://studio.goodloop.si'},
  });
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 'owner-tok', canPush: true},
    TEST_SECRET,
  );

  // TOCTOU 窗口：预检时 HEAD == sha-base-1，但 PATCH 时远端被并发推进返回 422
  const res = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      confirm: true,
      action: 'save_doc',
      docId: 'tools',
      ext: '.md',
      baseSha: 'sha-base-1',
      content: '# 工具\n',
    }),
  });
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as {code: string}).code, 'sha-conflict');
  assert.equal(patchAttempts, 1, '携带 expectedBaseSha 时绝不允许静默重试覆盖');
});

test('worker 属性测试：访问控制在任意 (login, canPush, policyMode, kvError) 组合下严格 Fail-Closed', async () => {
  const fc = (await import('fast-check')).default;
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('AdgaiWalker', 'alice', 'bob'),
      fc.boolean(),
      fc.constantFrom('owner_only', 'collaborators', 'corrupt_kv'),
      async (login, canPush, mode) => {
        const {gateway} = makeMockGateway({canPush, login});
        const kv = {
          async get() {
            if (mode === 'corrupt_kv') throw new Error('kv down');
            return JSON.stringify({mode, updatedAt: null, updatedBy: null});
          },
          async put() {},
          async delete() {},
        };
        const app = createStudioApp({
          gateway,
          envOverride: {
            SESSION_SECRET: TEST_SECRET,
            GITHUB_REPO_OWNER: 'AdgaiWalker',
            AUTH_HANDSHAKES: kv,
          },
        });
        const token = await sealSession({login, avatarUrl: '', accessToken: 'tok', canPush}, TEST_SECRET);
        const r = await app.request('/api/auth/me', {headers: {Authorization: `Bearer ${token}`}});
        const isOwner = login === 'AdgaiWalker';
        const shouldAllow = canPush && (mode === 'collaborators' || isOwner);
        assert.equal(r.status, shouldAllow ? 200 : 403);
      },
    ),
    {seed: 20261220, numRuns: 36},
  );
});

test('worker: L2 KV 跨实例不可变快照缓存命中时零 tree/blob 上游请求', async () => {
  const {GitHubRepoGateway} = await import('./github.ts');
  const kvStore = new Map<string, string>();
  const kv = {
    async get(k: string) {
      return kvStore.get(k) ?? null;
    },
    async put(k: string, v: string) {
      kvStore.set(k, v);
    },
  };
  let treeOrBlobCalls = 0;
  let totalCalls = 0;
  const mockFetch = (async (input: string | URL | Request) => {
    totalCalls += 1;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/git/ref/heads/main')) return Response.json({object: {sha: 'kv-unique-sha-999'}});
    if (url.includes('/actions/runs')) return Response.json({workflow_runs: []});
    treeOrBlobCalls += 1;
    if (url.includes('/git/trees/')) return Response.json({tree: [{path: 'docs/tools.md', type: 'blob', sha: 'b1'}]});
    if (url.includes('/contents/content/goodloop-tree.json')) {
      return Response.json({content: Buffer.from(JSON.stringify({id: 'goodloop', parentId: null, children: []})).toString('base64')});
    }
    if (url.includes('/contents/content/streams.json')) {
      return Response.json({content: Buffer.from(JSON.stringify({version: 1, streams: []})).toString('base64')});
    }
    if (url.includes('/git/blobs/')) return Response.json({content: Buffer.from('# 工具\n').toString('base64')});
    return new Response('not found', {status: 404});
  }) as typeof fetch;

  const gw1 = new GitHubRepoGateway({
    owner: 'AdgaiWalker',
    repo: 'kv-cache-test-repo',
    branch: 'main',
    fetchImpl: mockFetch,
    snapshotStore: kv,
  });
  const first = await gw1.getRepoState('tok');
  assert.equal(first.headSha, 'kv-unique-sha-999');
  assert(kvStore.has('snap:AdgaiWalker/kv-cache-test-repo@kv-unique-sha-999'));

  // 模拟全新边缘实例直接命中 L2 KV
  kvStore.set('snap:AdgaiWalker/kv-cold-instance@kv-unique-sha-999', kvStore.get('snap:AdgaiWalker/kv-cache-test-repo@kv-unique-sha-999')!);
  totalCalls = 0;
  treeOrBlobCalls = 0;
  const gw2 = new GitHubRepoGateway({
    owner: 'AdgaiWalker',
    repo: 'kv-cold-instance',
    branch: 'main',
    fetchImpl: mockFetch,
    snapshotStore: kv,
  });
  const second = await gw2.getRepoState('tok');
  assert.equal(second.docs[0]?.docId, 'tools');
  assert.equal(treeOrBlobCalls, 0, '冷实例命中 L2 KV 时不得发 tree/blob 请求');
  assert.equal(totalCalls, 2, '仅发 ref HEAD + actions runs 2 次请求');
});

test('worker: POST /api/telemetry 匿名采集与 GET /api/telemetry/summary 鉴权汇总', async () => {
  const app = createStudioApp({
    envOverride: {
      SESSION_SECRET: 'test-session-secret-0123456789abcdef',
      GITHUB_REPO_OWNER: 'AdgaiWalker',
      GITHUB_REPO_NAME: 'make-ai-work-for-you',
      STUDIO_ORIGIN: 'https://studio.goodloop.si',
    },
  });

  // 1. 无效负载返回 400，且允许主站跨域回传
  const bad = await app.request('/api/telemetry', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: 'https://goodloop.si'},
    body: JSON.stringify({type: 'search_zero_hit', path: '/start/handbook', query: 'a'}),
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), 'https://goodloop.si');

  // 2. 合法事件均返回 202
  for (const payload of [
    {type: 'page_view', path: '/start/handbook', locale: 'zh-Hans'},
    {type: 'copy_prompt', path: '/start/handbook', locale: 'zh-Hans', label: '首课派单模板'},
    {type: 'search_zero_hit', path: '/start/handbook', locale: 'zh-Hans', query: 'MCP 部署'},
    {type: 'doc_feedback', path: '/start/tools', locale: 'zh-Hans', label: 'helpful'},
    {type: 'doc_feedback', path: '/start/tools', locale: 'zh-Hans', label: 'broken'},
  ]) {
    const res = await app.request('/api/telemetry', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Origin: 'https://goodloop.si'},
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, 202);
  }

  // 3. 汇总接口未登录返回 401
  const unauth = await app.request('/api/telemetry/summary?days=7');
  assert.equal(unauth.status, 401);

  // 4. 站长鉴权读取汇总准确
  const token = await sealSession(
    {login: 'AdgaiWalker', avatarUrl: '', accessToken: 'gho_test', canPush: true},
    'test-session-secret-0123456789abcdef',
  );
  const summaryRes = await app.request('/api/telemetry/summary?days=7', {
    headers: {Authorization: `Bearer ${token}`},
  });
  assert.equal(summaryRes.status, 200);
  const summary = (await summaryRes.json()) as {
    days: number;
    totals: {page_view: number; copy_prompt: number; search_zero_hit: number; helpful: number; broken: number};
    topPrompts: Array<{key: string; count: number}>;
    topZeroHits: Array<{key: string; count: number}>;
    pageFeedback: Array<{path: string; helpful: number; broken: number}>;
  };
  assert.equal(summary.days, 7);
  assert.deepEqual(summary.totals, {page_view: 1, copy_prompt: 1, search_zero_hit: 1, helpful: 1, broken: 1});
  assert.equal(summary.topPrompts[0]?.key, '/start/handbook · 首课派单模板');
  assert.equal(summary.topZeroHits[0]?.key, 'mcp 部署');
  assert.deepEqual(summary.pageFeedback[0], {path: '/start/tools', helpful: 1, broken: 1});
});

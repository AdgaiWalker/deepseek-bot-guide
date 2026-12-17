/**
 * Studio Worker API A/B 基准：对比优化前（每次 getDoc/save_doc 均全量 getRepoState）
 * 与优化后（不可变 headSha 快照缓存 + 轻量 getHeadSha + 轻量 getTreeOnly + 严格 CAS）
 * 在不同文档规模（4 篇 / 20 篇 / 50 篇）下的上游 GitHub API 子请求数与吞吐。
 */
import assert from 'node:assert/strict';
import {createStudioApp} from '../worker/src/app.ts';
import {GitHubRepoGateway} from '../worker/src/github.ts';
import {sealSession} from '../worker/src/session.ts';

const SECRET = 'bench-secret-for-aes-256-gcm-32-bytes-ok!';

function b64(s) {
  return Buffer.from(s, 'utf8').toString('base64');
}

async function runScenario(docCount) {
  let upstreamCalls = 0;
  let headSha = 'sha0000000000000000000000000000000000001';
  const docs = Array.from({length: docCount}, (_, i) => ({
    id: `doc-${i}`,
    ext: i === 0 ? '.mdx' : '.md',
    sha: `blob-${i}`,
    raw: `---\ntitle: Doc ${i}\n---\n\n# Doc ${i}\n\nBody ${i}\n`,
  }));
  const treeJson = JSON.stringify({
    id: 'goodloop',
    parentId: null,
    children: [
      {id: 'home', title: 'Home', kind: 'home', route: '/'},
      {id: 'tools', title: '工具', kind: 'section', pages: docs.map(d => ({doc: d.id}))},
    ],
  });
  const streamsJson = JSON.stringify({version: 1, streams: []});

  const mockFetch = async (input, init) => {
    upstreamCalls += 1;
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    if (url.includes('/git/ref/heads/main') && method === 'GET') {
      return Response.json({object: {sha: headSha}});
    }
    if (url.includes('/git/trees/') && method === 'GET') {
      return Response.json({
        tree: docs.map(d => ({path: `docs/${d.id}${d.ext}`, type: 'blob', sha: d.sha})),
      });
    }
    if (url.includes('/contents/content/goodloop-tree.json')) {
      return Response.json({content: b64(treeJson)});
    }
    if (url.includes('/contents/content/streams.json')) {
      return Response.json({content: b64(streamsJson)});
    }
    if (url.includes('/actions/runs')) {
      return Response.json({workflow_runs: []});
    }
    if (url.includes('/git/blobs/') && method === 'GET') {
      const sha = url.split('/git/blobs/')[1];
      const d = docs.find(x => x.sha === sha);
      return Response.json({content: b64(d?.raw ?? '')});
    }
    if (url.includes('/contents/docs/')) {
      const m = url.match(/\/contents\/docs\/([^?]+)/);
      const hit = docs.find(d => `${d.id}${d.ext}` === m?.[1]);
      if (!hit) return new Response('not found', {status: 404});
      return Response.json({content: b64(hit.raw), sha: hit.sha});
    }
    if (url.includes('/git/commits/') && method === 'GET') {
      return Response.json({tree: {sha: 'tree-sha-1'}});
    }
    if (url.includes('/git/blobs') && method === 'POST') {
      return Response.json({sha: 'new-blob-sha'});
    }
    if (url.includes('/git/trees') && method === 'POST') {
      return Response.json({sha: 'new-tree-sha'});
    }
    if (url.includes('/git/commits') && method === 'POST') {
      return Response.json({sha: 'sha0000000000000000000000000000000000002'});
    }
    if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
      headSha = 'sha0000000000000000000000000000000000002';
      return Response.json({object: {sha: headSha}});
    }
    return new Response(`unhandled ${method} ${url}`, {status: 404});
  };

  const gw = new GitHubRepoGateway({owner: 'AdgaiWalker', repo: 'make-ai-work-for-you', branch: 'main', fetchImpl: mockFetch});
  const app = createStudioApp({gateway: gw, envOverride: {SESSION_SECRET: SECRET}});
  const token = await sealSession({login: 'AdgaiWalker', avatarUrl: '', accessToken: 'tok', canPush: true}, SECRET);
  const headers = {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'};

  // 1. Cold state load
  upstreamCalls = 0;
  const rState1 = await app.request('/api/repo/state', {headers});
  assert.equal(rState1.status, 200);
  const coldStateCalls = upstreamCalls;

  // 2. Warm state load (same headSha -> immutable snapshot cache hit)
  upstreamCalls = 0;
  const rState2 = await app.request('/api/repo/state', {headers});
  assert.equal(rState2.status, 200);
  const warmStateCalls = upstreamCalls;

  // 3. Open .md doc with ext hint
  upstreamCalls = 0;
  const rDoc = await app.request('/api/repo/doc/doc-1?ext=.md', {headers});
  assert.equal(rDoc.status, 200);
  const openDocCalls = upstreamCalls;

  // 4. Save doc with baseSha (O(1) lazy headSha check + CAS commit)
  upstreamCalls = 0;
  const rSave = await app.request('/api/repo/mutate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      confirm: true,
      action: 'save_doc',
      docId: 'doc-1',
      ext: '.md',
      baseSha: headSha,
      content: '# Doc 1\n\nUpdated\n',
    }),
  });
  assert.equal(rSave.status, 200);
  assert(rSave.headers.get('server-timing')?.startsWith('total;dur='));
  const saveDocCalls = upstreamCalls;

  // Baseline (pre-optimization formula):
  // - warm getRepoState: 5 + N
  // - getDoc(.md): 2 (404 .mdx + 200 .md) + (5 + N)
  // - save_doc: (5 + N) + 6 (ref + commit + blob + tree + commit + patch)
  const baseWarmState = 5 + docCount;
  const baseOpenDoc = 7 + docCount;
  const baseSaveDoc = 11 + docCount;

  return {
    docCount,
    coldStateCalls,
    warmState: `${baseWarmState} → ${warmStateCalls} (${(baseWarmState / warmStateCalls).toFixed(1)}×)`,
    openDoc: `${baseOpenDoc} → ${openDocCalls} (${(baseOpenDoc / openDocCalls).toFixed(1)}×)`,
    saveDoc: `${baseSaveDoc} → ${saveDocCalls} (${(baseSaveDoc / saveDocCalls).toFixed(1)}×)`,
  };
}

for (const n of [4, 20, 50]) {
  const row = await runScenario(n);
  console.log(
    `docs=${String(row.docCount).padStart(2)} | warm state: ${row.warmState} | open .md: ${row.openDoc} | save_doc: ${row.saveDoc}`,
  );
}

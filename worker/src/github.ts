import type {StreamsRegistry} from '@stream-river/core';

export interface DocSummary {
  docId: string;
  ext: '.md' | '.mdx';
  title: string;
  hasMdxComponents: boolean;
}

export interface RepoStateSnapshot {
  headSha: string;
  tree: Record<string, unknown>;
  streams: StreamsRegistry;
  docs: DocSummary[];
  i18nDocPaths?: Record<string, string[]>;
  recentRuns: Array<{
    id: string;
    name: string;
    displayTitle?: string;
    headSha?: string;
    status: string;
    conclusion: string | null;
    htmlUrl: string;
    createdAt: string;
  }>;
}

export interface RepoDocDetail {
  docId: string;
  ext: '.md' | '.mdx';
  raw: string;
  sha: string;
  hasMdxComponents: boolean;
}

export interface AtomicMutationFiles {
  upsert: Array<{path: string; content: string; encoding?: 'utf-8' | 'base64'}>;
  remove?: string[];
  message: string;
  /** 显式传入时执行严格 CAS 写入：禁止在 409/422 时静默 rebase 覆盖 */
  expectedBaseSha?: string;
  prTitle?: string;
  prBody?: string;
}

export interface MutationResult {
  mode: 'commit' | 'pr';
  commitSha?: string;
  prUrl?: string;
  checksUrl: string;
}

export interface RepoGateway {
  getUserAndPermissions(accessToken: string): Promise<{login: string; avatarUrl: string; canPush: boolean}>;
  getHeadSha?(accessToken: string): Promise<string>;
  getRepoState(accessToken: string): Promise<RepoStateSnapshot>;
  getTreeOnly?(accessToken: string): Promise<Record<string, unknown>>;
  getDoc(accessToken: string, docId: string, preferredExt?: '.md' | '.mdx'): Promise<RepoDocDetail | null>;
  commitOrPr(
    accessToken: string,
    canPush: boolean,
    userLogin: string,
    plan: AtomicMutationFiles,
  ): Promise<MutationResult>;
}

export interface SnapshotKvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: {expirationTtl?: number}): Promise<void>;
}

export interface GitHubGatewayConfig {
  owner: string;
  repo: string;
  branch: string;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  snapshotStore?: SnapshotKvStore;
}

export function detectHasMdxComponents(raw: string, ext: '.md' | '.mdx'): boolean {
  if (ext !== '.mdx') return false;
  return /^\s*import\s+.+\s+from\s+/m.test(raw) || /<[A-Z][A-Za-z0-9]*(?:\s|\/?>)/.test(raw);
}

export function extractSimpleDocTitle(raw: string, fallback: string): string {
  const fmTitle = raw.match(/^---[\s\S]*?^title:\s*["']?([^"'\n]+)["']?\s*$/m);
  if (fmTitle?.[1]?.trim()) return fmTitle[1].trim();
  const h1 = raw.match(/^#[ \t]+(.+?)[ \t]*$/m);
  if (h1?.[1]?.trim()) return h1[1].trim();
  return fallback;
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function decodeUtf8Base64(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

interface CachedStaticSnapshot {
  tree: Record<string, unknown>;
  streams: StreamsRegistry;
  docs: DocSummary[];
  i18nDocPaths: Record<string, string[]>;
}

const immutableSnapshotCache = new Map<string, CachedStaticSnapshot>();

const SNAPSHOT_KV_TTL_SEC = 3600;

export class GitHubRepoGateway implements RepoGateway {
  private readonly apiBase: string;
  private readonly fetcher: typeof fetch;
  private readonly owner: string;
  private readonly repo: string;
  private readonly branch: string;
  private readonly snapshotStore?: SnapshotKvStore;

  constructor(cfg: GitHubGatewayConfig) {
    this.owner = cfg.owner;
    this.repo = cfg.repo;
    this.branch = cfg.branch;
    this.apiBase = (cfg.apiBase ?? 'https://api.github.com').replace(/\/+$/, '');
    this.fetcher = cfg.fetchImpl
      ? (input, init) => cfg.fetchImpl!(input, init)
      : (input, init) => fetch(input, init);
    this.snapshotStore = cfg.snapshotStore;
  }

  private async gh<T>(token: string, path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetcher(`${this.apiBase}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'GoodloopStudioWorker/1.0',
        ...(init?.body ? {'Content-Type': 'application/json'} : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const err = new Error(`GitHub API ${res.status} ${path}: ${body.slice(0, 200)}`) as Error & {status?: number};
      err.status = res.status;
      throw err;
    }
    return (await res.json()) as T;
  }

  async getUserAndPermissions(accessToken: string) {
    const [user, repoInfo] = await Promise.all([
      this.gh<{login: string; avatar_url?: string}>(accessToken, '/user'),
      this.gh<{permissions?: {push?: boolean}}>(accessToken, `/repos/${this.owner}/${this.repo}`),
    ]);
    return {
      login: user.login,
      avatarUrl: user.avatar_url ?? '',
      canPush: Boolean(repoInfo.permissions?.push),
    };
  }

  async getHeadSha(accessToken: string): Promise<string> {
    const ref = await this.gh<{object: {sha: string}}>(
      accessToken,
      `/repos/${this.owner}/${this.repo}/git/ref/heads/${encodeURIComponent(this.branch)}`,
    );
    return ref.object.sha;
  }

  async getRepoState(accessToken: string): Promise<RepoStateSnapshot> {
    const headSha = await this.getHeadSha(accessToken);
    const cacheKey = `${this.owner}/${this.repo}@${headSha}`;
    const kvKey = `snap:${cacheKey}`;
    let staticSnap = immutableSnapshotCache.get(cacheKey);

    const runsPromise = this.gh<{
      workflow_runs?: Array<{
        id: number;
        name: string;
        display_title?: string;
        head_sha?: string;
        head_commit?: {message?: string};
        status: string;
        conclusion: string | null;
        html_url: string;
        created_at: string;
      }>;
    }>(
      accessToken,
      `/repos/${this.owner}/${this.repo}/actions/runs?per_page=8`,
    ).catch(() => ({workflow_runs: []}));

    // L2 Cloudflare KV 跨实例不可变快照缓存（按不可变 headSha 命中，故障静默回退）
    if (!staticSnap && this.snapshotStore) {
      try {
        const rawKv = await this.snapshotStore.get(kvKey);
        if (rawKv) {
          const parsed = JSON.parse(rawKv) as CachedStaticSnapshot;
          if (parsed && parsed.tree && parsed.streams && Array.isArray(parsed.docs)) {
            staticSnap = parsed;
            immutableSnapshotCache.set(cacheKey, staticSnap);
          }
        }
      } catch {
        // KV 读取失败时静默回退 GitHub 源站
      }
    }

    if (!staticSnap) {
      const [treeRes, treeJsonRes, streamsJsonRes] = await Promise.all([
        this.gh<{tree: Array<{path: string; type: string; sha: string}>}>(
          accessToken,
          `/repos/${this.owner}/${this.repo}/git/trees/${headSha}?recursive=1`,
        ),
        this.gh<{content: string}>(
          accessToken,
          `/repos/${this.owner}/${this.repo}/contents/content/goodloop-tree.json?ref=${headSha}`,
        ),
        this.gh<{content: string}>(
          accessToken,
          `/repos/${this.owner}/${this.repo}/contents/content/streams.json?ref=${headSha}`,
        ),
      ]);

      const tree = JSON.parse(decodeUtf8Base64(treeJsonRes.content)) as Record<string, unknown>;
      const streams = JSON.parse(decodeUtf8Base64(streamsJsonRes.content)) as StreamsRegistry;

      const docEntries = treeRes.tree.filter(
        e => e.type === 'blob' && /^docs\/.+\.mdx?$/.test(e.path),
      );
      const docs: DocSummary[] = await Promise.all(
        docEntries.map(async entry => {
          const ext = entry.path.endsWith('.mdx') ? '.mdx' : '.md';
          const docId = entry.path.slice('docs/'.length, -ext.length);
          const blob = await this.gh<{content: string}>(
            accessToken,
            `/repos/${this.owner}/${this.repo}/git/blobs/${entry.sha}`,
          );
          const raw = decodeUtf8Base64(blob.content);
          return {
            docId,
            ext,
            title: extractSimpleDocTitle(raw, docId),
            hasMdxComponents: detectHasMdxComponents(raw, ext),
          };
        }),
      );

      const i18nDocPaths: Record<string, string[]> = {};
      for (const entry of treeRes.tree) {
        if (entry.type !== 'blob') continue;
        const m = entry.path.match(/^i18n\/[^/]+\/docusaurus-plugin-content-docs\/current\/(.+)\.mdx?$/);
        if (!m?.[1]) continue;
        const docId = m[1];
        (i18nDocPaths[docId] ??= []).push(entry.path);
      }

      staticSnap = {tree, streams, docs, i18nDocPaths};
      if (immutableSnapshotCache.size > 16) {
        const oldest = immutableSnapshotCache.keys().next().value;
        if (oldest) immutableSnapshotCache.delete(oldest);
      }
      immutableSnapshotCache.set(cacheKey, staticSnap);
      if (this.snapshotStore) {
        await this.snapshotStore.put(kvKey, JSON.stringify(staticSnap), {expirationTtl: SNAPSHOT_KV_TTL_SEC}).catch(() => {});
      }
    }

    const runsRes = await runsPromise;
    const recentRuns = (runsRes.workflow_runs ?? []).map(r => {
      const firstCommitLine = r.head_commit?.message?.split('\n')[0]?.trim();
      return {
        id: String(r.id),
        name: r.name,
        displayTitle: firstCommitLine || r.display_title?.trim() || r.name,
        headSha: r.head_sha?.slice(0, 7),
        status: r.status,
        conclusion: r.conclusion,
        htmlUrl: r.html_url,
        createdAt: r.created_at,
      };
    });

    return {
      headSha,
      tree: structuredClone(staticSnap.tree),
      streams: structuredClone(staticSnap.streams),
      docs: structuredClone(staticSnap.docs),
      i18nDocPaths: structuredClone(staticSnap.i18nDocPaths),
      recentRuns,
    };
  }

  async getTreeOnly(accessToken: string): Promise<Record<string, unknown>> {
    const treeJsonRes = await this.gh<{content: string}>(
      accessToken,
      `/repos/${this.owner}/${this.repo}/contents/content/goodloop-tree.json?ref=${encodeURIComponent(this.branch)}`,
    );
    return JSON.parse(decodeUtf8Base64(treeJsonRes.content)) as Record<string, unknown>;
  }

  private async tryFetchDocExt(accessToken: string, docId: string, ext: '.md' | '.mdx'): Promise<RepoDocDetail | null> {
    try {
      const file = await this.gh<{content: string; sha: string}>(
        accessToken,
        `/repos/${this.owner}/${this.repo}/contents/docs/${docId}${ext}?ref=${encodeURIComponent(this.branch)}`,
      );
      const raw = decodeUtf8Base64(file.content);
      return {
        docId,
        ext,
        raw,
        sha: file.sha,
        hasMdxComponents: detectHasMdxComponents(raw, ext),
      };
    } catch (err) {
      if ((err as {status?: number}).status === 404) return null;
      throw err;
    }
  }

  async getDoc(accessToken: string, docId: string, preferredExt?: '.md' | '.mdx'): Promise<RepoDocDetail | null> {
    if (preferredExt) {
      const primary = await this.tryFetchDocExt(accessToken, docId, preferredExt);
      if (primary) return primary;
      return this.tryFetchDocExt(accessToken, docId, preferredExt === '.md' ? '.mdx' : '.md');
    }
    const [mdDoc, mdxDoc] = await Promise.all([
      this.tryFetchDocExt(accessToken, docId, '.md'),
      this.tryFetchDocExt(accessToken, docId, '.mdx'),
    ]);
    return mdxDoc ?? mdDoc;
  }

  private async atomicCommitOnOwnerRepo(
    token: string,
    targetOwner: string,
    targetRepo: string,
    targetBranch: string,
    plan: AtomicMutationFiles,
    createBranchFromSha?: string,
  ): Promise<string> {
    const baseSha =
      createBranchFromSha ??
      plan.expectedBaseSha ??
      (
        await this.gh<{object: {sha: string}}>(
          token,
          `/repos/${targetOwner}/${targetRepo}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
        )
      ).object.sha;

    const baseCommit = await this.gh<{tree: {sha: string}}>(
      token,
      `/repos/${targetOwner}/${targetRepo}/git/commits/${baseSha}`,
    );

    const treeEntries: Array<{path: string; mode: '100644'; type: 'blob'; sha: string | null}> = [];
    for (const file of plan.upsert) {
      const blobContent = file.encoding === 'base64' ? file.content : encodeUtf8Base64(file.content);
      const blob = await this.gh<{sha: string}>(
        token,
        `/repos/${targetOwner}/${targetRepo}/git/blobs`,
        {
          method: 'POST',
          body: JSON.stringify({content: blobContent, encoding: 'base64'}),
        },
      );
      treeEntries.push({path: file.path, mode: '100644', type: 'blob', sha: blob.sha});
    }
    for (const rel of plan.remove ?? []) {
      treeEntries.push({path: rel, mode: '100644', type: 'blob', sha: null});
    }

    const nextTree = await this.gh<{sha: string}>(
      token,
      `/repos/${targetOwner}/${targetRepo}/git/trees`,
      {
        method: 'POST',
        body: JSON.stringify({base_tree: baseCommit.tree.sha, tree: treeEntries}),
      },
    );

    const nextCommit = await this.gh<{sha: string}>(
      token,
      `/repos/${targetOwner}/${targetRepo}/git/commits`,
      {
        method: 'POST',
        body: JSON.stringify({message: plan.message, tree: nextTree.sha, parents: [baseSha]}),
      },
    );

    if (createBranchFromSha) {
      await this.gh(token, `/repos/${targetOwner}/${targetRepo}/git/refs`, {
        method: 'POST',
        body: JSON.stringify({ref: `refs/heads/${targetBranch}`, sha: nextCommit.sha}),
      });
    } else {
      await this.gh(
        token,
        `/repos/${targetOwner}/${targetRepo}/git/refs/heads/${encodeURIComponent(targetBranch)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({sha: nextCommit.sha, force: false}),
        },
      );
    }

    return nextCommit.sha;
  }

  async commitOrPr(
    accessToken: string,
    canPush: boolean,
    userLogin: string,
    plan: AtomicMutationFiles,
  ): Promise<MutationResult> {
    const checksUrl = `https://github.com/${this.owner}/${this.repo}/actions`;

    if (canPush) {
      // 若携带 expectedBaseSha，执行严格 CAS：遇到 409/422 立即失败抛出 sha-conflict，严禁静默 rebase 覆盖
      const maxAttempts = plan.expectedBaseSha ? 1 : 2;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const commitSha = await this.atomicCommitOnOwnerRepo(
            accessToken,
            this.owner,
            this.repo,
            this.branch,
            plan,
          );
          return {mode: 'commit', commitSha, checksUrl};
        } catch (err) {
          const status = (err as {status?: number}).status;
          if (status === 409 || status === 422) {
            if (plan.expectedBaseSha) {
              const conflictErr = new Error('远端仓库在写入窗口内已有新提交，CAS 乐观锁已拦截覆盖') as Error & {
                status?: number;
                code?: string;
              };
              conflictErr.status = 409;
              conflictErr.code = 'sha-conflict';
              throw conflictErr;
            }
            if (attempt === 0) continue;
          }
          throw err;
        }
      }
    }

    // Track B: External collaborator -> Fork + branch + Pull Request
    const upstreamRef = await this.gh<{object: {sha: string}}>(
      accessToken,
      `/repos/${this.owner}/${this.repo}/git/ref/heads/${encodeURIComponent(this.branch)}`,
    );
    await this.gh(accessToken, `/repos/${this.owner}/${this.repo}/forks`, {method: 'POST'});
    const prBranch = `river/update-${Date.now()}`;
    const commitSha = await this.atomicCommitOnOwnerRepo(
      accessToken,
      userLogin,
      this.repo,
      prBranch,
      plan,
      upstreamRef.object.sha,
    );
    const pr = await this.gh<{html_url: string}>(
      accessToken,
      `/repos/${this.owner}/${this.repo}/pulls`,
      {
        method: 'POST',
        body: JSON.stringify({
          title: plan.prTitle ?? plan.message,
          head: `${userLogin}:${prBranch}`,
          base: this.branch,
          body: plan.prBody ?? `Submitted via Goodloop Studio.\n\nCommit: \`${commitSha}\``,
        }),
      },
    );
    return {mode: 'pr', commitSha, prUrl: pr.html_url, checksUrl};
  }
}

import {execFile} from 'node:child_process';
import {mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {promisify} from 'node:util';
import type {StreamsRegistry} from '@stream-river/core';
import {
  detectHasMdxComponents,
  extractSimpleDocTitle,
  type AtomicMutationFiles,
  type DocSummary,
  type MutationResult,
  type RepoDocDetail,
  type RepoGateway,
  type RepoStateSnapshot,
} from './github.ts';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const {stdout} = await execFileAsync('git', args, {cwd, encoding: 'utf8'});
  return stdout.trim();
}

/**
 * 仅用于本地开发与真实浏览器 E2E 沙盒测试的本地 Git 仓库适配器（不进入 Cloudflare Worker 生产构建）。
 */
export class LocalSandboxRepoGateway implements RepoGateway {
  private readonly repoDir: string;
  private readonly canPushDefault: boolean;

  constructor(repoDir: string, canPushDefault = true) {
    this.repoDir = repoDir;
    this.canPushDefault = canPushDefault;
  }

  async getUserAndPermissions() {
    return {
      login: 'local-maintainer',
      avatarUrl: '',
      canPush: this.canPushDefault,
    };
  }

  async getRepoState(): Promise<RepoStateSnapshot> {
    const headSha = await git(this.repoDir, ['rev-parse', 'HEAD']);
    const tree = JSON.parse(
      await readFile(join(this.repoDir, 'content/goodloop-tree.json'), 'utf8'),
    ) as Record<string, unknown>;
    const streams = JSON.parse(
      await readFile(join(this.repoDir, 'content/streams.json'), 'utf8'),
    ) as StreamsRegistry;

    const entries = await readdir(join(this.repoDir, 'docs'));
    const docs: DocSummary[] = [];
    for (const name of entries) {
      if (!name.endsWith('.md') && !name.endsWith('.mdx')) continue;
      const ext = name.endsWith('.mdx') ? '.mdx' : '.md';
      const docId = name.slice(0, -ext.length);
      const raw = await readFile(join(this.repoDir, 'docs', name), 'utf8');
      docs.push({
        docId,
        ext,
        title: extractSimpleDocTitle(raw, docId),
        hasMdxComponents: detectHasMdxComponents(raw, ext),
      });
    }

    const i18nDocPaths: Record<string, string[]> = {};
    try {
      const locales = await readdir(join(this.repoDir, 'i18n'), {withFileTypes: true});
      const walkLocaleDocs = async (locale: string, relDir: string) => {
        const baseRel = `i18n/${locale}/docusaurus-plugin-content-docs/current`;
        const fullDir = relDir ? join(this.repoDir, baseRel, relDir) : join(this.repoDir, baseRel);
        let items;
        try {
          items = await readdir(fullDir, {withFileTypes: true});
        } catch {
          return;
        }
        for (const item of items) {
          const nextRel = relDir ? `${relDir}/${item.name}` : item.name;
          if (item.isDirectory()) {
            await walkLocaleDocs(locale, nextRel);
          } else if (item.isFile() && (item.name.endsWith('.md') || item.name.endsWith('.mdx'))) {
            const ext = item.name.endsWith('.mdx') ? '.mdx' : '.md';
            const docId = nextRel.slice(0, -ext.length);
            (i18nDocPaths[docId] ??= []).push(`${baseRel}/${nextRel}`);
          }
        }
      };
      for (const loc of locales) {
        if (loc.isDirectory()) await walkLocaleDocs(loc.name, '');
      }
    } catch {
      // i18n directory is optional
    }

    const logLine = await git(this.repoDir, ['log', '-n', '5', '--format=%H|%s|%cI']);
    const recentRuns = logLine
      .split('\n')
      .filter(Boolean)
      .map(line => {
        const [sha, subject, createdAt] = line.split('|');
        return {
          id: sha ?? 'local',
          name: subject ?? 'commit',
          status: 'completed',
          conclusion: 'success',
          htmlUrl: `https://github.com/AdgaiWalker/make-ai-work-for-you/commit/${sha}`,
          createdAt: createdAt ?? new Date().toISOString(),
        };
      });

    return {headSha, tree, streams, docs, i18nDocPaths, recentRuns};
  }

  async getDoc(_token: string, docId: string): Promise<RepoDocDetail | null> {
    for (const ext of ['.mdx', '.md'] as const) {
      try {
        const raw = await readFile(join(this.repoDir, 'docs', `${docId}${ext}`), 'utf8');
        return {
          docId,
          ext,
          raw,
          sha: `local-${docId}`,
          hasMdxComponents: detectHasMdxComponents(raw, ext),
        };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw err;
      }
    }
    return null;
  }

  async commitOrPr(
    _token: string,
    canPush: boolean,
    _userLogin: string,
    plan: AtomicMutationFiles,
  ): Promise<MutationResult> {
    for (const file of plan.upsert) {
      const full = join(this.repoDir, file.path);
      await mkdir(dirname(full), {recursive: true});
      if (file.encoding === 'base64') {
        await writeFile(full, Buffer.from(file.content, 'base64'));
      } else {
        await writeFile(full, file.content, 'utf8');
      }
    }
    for (const rel of plan.remove ?? []) {
      await rm(join(this.repoDir, rel), {force: true});
    }
    await git(this.repoDir, ['add', '-A']);
    const status = await git(this.repoDir, ['status', '--porcelain']);
    if (status) {
      await git(this.repoDir, ['commit', '-m', plan.message]);
    }
    const commitSha = await git(this.repoDir, ['rev-parse', 'HEAD']);
    if (!canPush) {
      return {
        mode: 'pr',
        commitSha,
        prUrl: `https://github.com/AdgaiWalker/make-ai-work-for-you/pull/local-${commitSha.slice(0, 7)}`,
        checksUrl: 'https://github.com/AdgaiWalker/make-ai-work-for-you/actions',
      };
    }
    return {
      mode: 'commit',
      commitSha,
      checksUrl: 'https://github.com/AdgaiWalker/make-ai-work-for-you/actions',
    };
  }
}

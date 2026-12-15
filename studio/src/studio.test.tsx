import {afterEach, describe, expect, it, vi} from 'vitest';
import {cleanup, render, screen, waitFor} from '@testing-library/react';
import {IngestWorkbench} from './views/IngestWorkbench.tsx';
import {
  canLeaveGroup,
  deleteEmptyGroupInTree,
  findDocLocation,
  moveDocInTree,
  renameGroupInTree,
  reorderDocInTree,
} from './tree-ops.ts';
import {studioApi, type StudioRepoState} from './api.ts';

const MOCK_STATE: StudioRepoState = {
  headSha: 'abcdef1234567',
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
          {
            id: 'beginner',
            title: '入门',
            kind: 'group',
            pages: [{doc: 'first-task'}, {doc: 'install'}],
          },
          {
            id: 'empty-group',
            title: '待填分组',
            kind: 'group',
            pages: [],
          },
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
    {docId: 'install', ext: '.md', title: '安装', hasMdxComponents: false},
    {docId: 'tools', ext: '.md', title: '工具', hasMdxComponents: false},
  ],
  protectedAnchors: {'first-task': ['#assign', '#review', '#tools', '#transfer']},
  recentRuns: [],
};

afterEach(cleanup);

describe('Goodloop Studio IngestWorkbench', () => {
  it('实时展示 AST 编译预览并自动降级多 H1，保护主标题与私密 404 防护标注', () => {
    render(
      <IngestWorkbench
        state={MOCK_STATE}
        candidate={{
          streamId: 'iwalk',
          streamName: 'Walker · Dora',
          streamOrigin: 'https://www.iwalk.pro',
          slug: 'bot',
          title: '个人 BOT 技术栈',
          rawContent: '# 1、底座\n\n正文内容。',
          format: 'gfm',
          sourcePublic: false,
        }}
        onSynced={vi.fn()}
        onReload={vi.fn(async () => {})}
        onStatus={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', {name: '个人 BOT 技术栈'})).toBeTruthy();
    expect(screen.getByText(/非公开源稿 · 404 防护生效/)).toBeTruthy();
    expect(screen.getByText(/已自动降级 1 处标题/)).toBeTruthy();
  });

  it('更新模式预选原分组与原 docId，且上游预览拉取失败时显式报错并禁点提交', async () => {
    const spy = vi.spyOn(studioApi, 'previewStreamContent').mockRejectedValueOnce(new Error('HTTP 502'));
    render(
      <IngestWorkbench
        state={MOCK_STATE}
        candidate={{
          streamId: 'iwalk',
          streamName: 'Walker · Dora',
          streamOrigin: 'https://www.iwalk.pro',
          slug: 'bot',
          title: '个人 BOT 技术栈',
          contentUrl: 'https://www.iwalk.pro/posts/bot/portable.md',
          format: 'portable-markdown/v1',
          sourcePublic: true,
          existingDocId: 'custom-bot',
          existingGroupId: 'tools',
          isUpdate: true,
        }}
        onSynced={vi.fn()}
        onReload={vi.fn(async () => {})}
        onStatus={vi.fn()}
      />,
    );

    const select = screen.getByLabelText('目标分组') as HTMLSelectElement;
    expect(select.value).toBe('tools');
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('HTTP 502');
    });
    const submitBtn = screen.getByRole('button', {name: '更新'}) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    spy.mockRestore();
  });
});

describe('Goodloop Studio tree-ops CRUD', () => {
  it('支持同组调序、跨组移动、分组重命名与删除空分组，并守住顶层单页栏目不变量', () => {
    const reordered = reorderDocInTree(MOCK_STATE.tree, 'install', -1);
    expect(reordered).not.toBeNull();
    expect(findDocLocation(reordered!, 'install')?.index).toBe(0);

    const moved = moveDocInTree(MOCK_STATE.tree, 'install', 'tools');
    expect(moved).not.toBeNull();
    expect(findDocLocation(moved!, 'install')?.groupId).toBe('tools');

    // 顶层 section.pages 仅剩 1 篇时不允许移出
    expect(canLeaveGroup(findDocLocation(MOCK_STATE.tree, 'tools'))).toBe(false);
    expect(moveDocInTree(MOCK_STATE.tree, 'tools', 'beginner')).toBeNull();

    const renamed = renameGroupInTree(MOCK_STATE.tree, 'empty-group', '实战案例');
    expect(renamed).not.toBeNull();
    expect(renamed!.children[1]?.children?.[1]?.title).toBe('实战案例');

    const deleted = deleteEmptyGroupInTree(MOCK_STATE.tree, 'empty-group');
    expect(deleted).not.toBeNull();
    expect(deleted!.children[1]?.children?.length).toBe(1);
    expect(deleteEmptyGroupInTree(MOCK_STATE.tree, 'beginner')).toBeNull();
  });
});

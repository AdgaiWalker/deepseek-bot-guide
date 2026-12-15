import {describe, expect, it, vi} from 'vitest';
import {render, screen} from '@testing-library/react';
import {IngestWorkbench} from './views/IngestWorkbench.tsx';
import type {StudioRepoState} from './api.ts';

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
        children: [{id: 'beginner', title: '入门', kind: 'group', pages: [{doc: 'first-task'}]}],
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
  protectedAnchors: {'first-task': ['#assign', '#review', '#tools', '#transfer']},
  recentRuns: [],
};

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
});

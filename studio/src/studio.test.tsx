import {afterEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {RIVER_EMBED_PROTOCOL_VERSION} from '@stream-river/core';

vi.mock('./components/MilkdownEditor.tsx', () => ({
  default: ({value, onChange, ariaLabel}: {value: string; onChange: (v: string) => void; ariaLabel?: string}) => (
    <textarea
      data-testid="milkdown-editor"
      aria-label={ariaLabel ?? '文档正文'}
      value={value}
      onChange={e => onChange(e.target.value)}
    />
  ),
}));

import {App} from './App.tsx';
import {buildDocTemplate, defaultTemplateForGroup} from './doc-templates.ts';
import {
  joinFrontmatter,
  normalizeMilkdownMarkdown,
  splitFrontmatter,
  reassembleEditableDocument,
  splitEditableDocument,
  updateDocumentTitle,
  updateFrontmatterFields,
} from './lib/milkdown-markdown.ts';
import {DeploysView} from './views/DeploysView.tsx';
import {IngestWorkbench} from './views/IngestWorkbench.tsx';
import {StreamsInboxView} from './views/StreamsInboxView.tsx';
import {previewMarked, TreeDocsView} from './views/TreeDocsView.tsx';
import {
  canLeaveGroup,
  deleteEmptyGroupInTree,
  findDocLocation,
  moveDocInTree,
  renameGroupInTree,
  reorderDocInTree,
} from './tree-ops.ts';
import {setStoredSessionToken, studioApi, type StudioRepoState} from './api.ts';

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

describe('Goodloop Studio iframe handoff + handshake login', () => {
  it('未登录收到 stream:handoff 时展示待载入提示，完成握手登录后自动进入收录工作台', async () => {
    setStoredSessionToken(null);
    window.history.replaceState({}, '', `/embed?embed=1&hostOrigin=${encodeURIComponent(window.location.origin)}`);
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({closed: false} as Window);
    const pollSpy = vi.spyOn(studioApi, 'pollAuthHandshake').mockResolvedValue({status: 'ready', token: 'sealed-jwe-token'});
    const meSpy = vi.spyOn(studioApi, 'me').mockResolvedValue({
      login: 'AdgaiWalker',
      avatarUrl: '',
      canPush: true,
      repo: 'AdgaiWalker/make-ai-work-for-you',
      branch: 'main',
    });
    const stateSpy = vi.spyOn(studioApi, 'getState').mockResolvedValue(MOCK_STATE);

    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', {name: /GitHub 登录/})).toBeTruthy());

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          protocol: RIVER_EMBED_PROTOCOL_VERSION,
          type: 'stream:init',
          streamId: 'iwalk',
          manifestUrl: 'https://www.iwalk.pro/.well-known/river.json',
          locale: 'zh-CN',
          theme: 'light',
        },
      }),
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          protocol: RIVER_EMBED_PROTOCOL_VERSION,
          type: 'stream:handoff',
          slug: 'bot',
          title: '跨站移交测试文',
          portableMarkdown: '# 1、章节\n\n测试正文。',
          sourcePublic: true,
          lang: 'zh-CN',
        },
      }),
    );

    await waitFor(() => expect(screen.getByText('登录后自动载入「跨站移交测试文」')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', {name: /GitHub 登录/}));

    await waitFor(
      () => {
        expect(screen.getByRole('heading', {name: '跨站移交测试文'})).toBeTruthy();
      },
      {timeout: 4000},
    );

    openSpy.mockRestore();
    pollSpy.mockRestore();
    meSpy.mockRestore();
    stateSpy.mockRestore();
    setStoredSessionToken(null);
  });

  it('非仓库协作者握手返回 denied 时保持未登录并展示拒绝提示', async () => {
    setStoredSessionToken(null);
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({closed: false} as Window);
    const pollSpy = vi.spyOn(studioApi, 'pollAuthHandshake').mockResolvedValue({
      status: 'denied',
      message: '当前 GitHub 账号（@stranger）未获得 Goodloop 仓库编辑权限',
    });

    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', {name: /GitHub 登录/})).toBeTruthy());
    fireEvent.click(screen.getByRole('button', {name: /GitHub 登录/}));

    await waitFor(
      () => {
        expect(screen.getByRole('status').textContent).toContain('@stranger');
      },
      {timeout: 3000},
    );
    expect(screen.getByRole('button', {name: /GitHub 登录/})).toBeTruthy();

    openSpy.mockRestore();
    pollSpy.mockRestore();
    setStoredSessionToken(null);
  });

  it('站长登录后显示共创准入开关并可一键切换，非站长协作者不显示该开关', async () => {
    setStoredSessionToken('owner-jwe');
    const meSpy = vi.spyOn(studioApi, 'me').mockResolvedValue({
      login: 'AdgaiWalker',
      avatarUrl: '',
      canPush: true,
      isOwner: true,
      accessMode: 'owner_only',
      accessUpdatedAt: null,
      repo: 'AdgaiWalker/make-ai-work-for-you',
      branch: 'main',
    });
    const stateSpy = vi.spyOn(studioApi, 'getState').mockResolvedValue(MOCK_STATE);
    const policySpy = vi.spyOn(studioApi, 'setAccessPolicy').mockResolvedValue({
      mode: 'collaborators',
      updatedAt: '2026-12-16T06:00:00.000Z',
      updatedBy: 'AdgaiWalker',
    });

    const view = render(<App />);
    const toggle = await screen.findByRole('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.textContent).toContain('仅自己');

    fireEvent.click(toggle);
    await waitFor(() => {
      expect(policySpy).toHaveBeenCalledWith('collaborators');
      expect(toggle.getAttribute('aria-checked')).toBe('true');
      expect(toggle.textContent).toContain('共创开');
    });

    view.unmount();

    // 非站长协作者登录时隐藏开关
    meSpy.mockResolvedValue({
      login: 'alice',
      avatarUrl: '',
      canPush: true,
      isOwner: false,
      accessMode: 'collaborators',
      accessUpdatedAt: '2026-12-16T06:00:00.000Z',
      repo: 'AdgaiWalker/make-ai-work-for-you',
      branch: 'main',
    });
    render(<App />);
    await waitFor(() => expect(screen.getByText('alice')).toBeTruthy());
    expect(screen.queryByRole('switch')).toBeNull();

    meSpy.mockRestore();
    stateSpy.mockRestore();
    policySpy.mockRestore();
    setStoredSessionToken(null);
  });
});

describe('Goodloop Studio prompt-page templates & preview', () => {
  it('按分组推荐默认模板并生成带可复制 prompt 围栏的纯 Markdown 骨架', () => {
    expect(defaultTemplateForGroup('give-first')).toBe('prompt');
    expect(defaultTemplateForGroup('toolkits')).toBe('tool');
    expect(defaultTemplateForGroup('co-create')).toBe('problem');

    const promptMd = buildDocTemplate('prompt', '测试: 提示词');
    expect(promptMd).toContain('title: "测试: 提示词"');
    expect(promptMd).toContain('stage: give');
    expect(promptMd).toContain('kind: prompt');
    expect(promptMd).toContain('```prompt title="复制到任意 AI 对话框"');

    const blankMd = buildDocTemplate('blank', '空白页');
    expect(blankMd).toBe('---\ntitle: 空白页\n---\n\n# 空白页\n\n');
  });

  it('新建页面时附带所选模板骨架并在预览区渲染 prompt 块与元信息条', async () => {
    const promptDocRaw = buildDocTemplate('prompt', '示例提示词页');
    const getDocSpy = vi.spyOn(studioApi, 'getDoc').mockResolvedValue({
      docId: 'first-task',
      ext: '.md',
      raw: promptDocRaw,
      sha: 'abc123',
      source: null,
      sourcePublic: true,
      hasMdxComponents: false,
      protectedAnchors: [],
    });
    const mutateSpy = vi.spyOn(studioApi, 'mutate').mockResolvedValue({
      mode: 'commit',
      commitSha: '1234567',
      checksUrl: 'https://github.com/AdgaiWalker/make-ai-work-for-you/actions',
    });

    const {container} = render(
      <TreeDocsView state={MOCK_STATE} onReload={vi.fn(async () => {})} onStatus={vi.fn()} />,
    );

    await waitFor(() => expect(getDocSpy).toHaveBeenCalledWith('first-task', '.mdx'));

    // 切换到预览，验证 frontmatter 元信息条与 prompt 块渲染
    fireEvent.click(screen.getByRole('button', {name: '预览'}));
    await waitFor(() => {
      expect(container.querySelector('.preview-meta')?.textContent).toContain('先用上');
      expect(container.querySelector('.preview-prompt')?.textContent).toContain('复制到任意 AI 对话框');
    });

    // 打开新建页面，提交默认模板
    fireEvent.click(screen.getByRole('button', {name: '新建页面'}));
    fireEvent.change(screen.getByLabelText('页面标题'), {target: {value: '新提示词页'}});
    fireEvent.change(screen.getByLabelText('页面 slug'), {target: {value: 'new-prompt-page'}});
    fireEvent.click(screen.getByRole('button', {name: '创建'}));

    await waitFor(() => {
      expect(mutateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          confirm: true,
          action: 'create_doc',
          baseSha: MOCK_STATE.headSha,
          docId: 'new-prompt-page',
          title: '新提示词页',
          content: expect.stringContaining('stage: give'),
        }),
      );
      const passedContent = (mutateSpy.mock.calls[0]?.[0] as {content?: string})?.content ?? '';
      expect(passedContent).toContain('```prompt');
    });

    getDocSpy.mockRestore();
    mutateSpy.mockRestore();
  });
});

describe('Goodloop Studio Milkdown 往返护栏、单回车换行与切换防丢稿', () => {
  it('normalizeMilkdownMarkdown 还原任务清单与裸 URL 转义，并豁免 prompt 围栏代码块', () => {
    const raw = [
      '- \\[ \\] 待办一项',
      '- \\[x\\] 已完成',
      '访问 https\\://goodloop.si/start/handbook 查看',
      '```prompt title="复制到任意 AI 对话框"',
      '- \\[ \\] 代码块内原样保留',
      '```',
    ].join('\n');
    const cleaned = normalizeMilkdownMarkdown(raw);
    expect(cleaned).toContain('- [ ] 待办一项');
    expect(cleaned).toContain('- [x] 已完成');
    expect(cleaned).toContain('https://goodloop.si/start/handbook');
    expect(cleaned).toContain('- \\[ \\] 代码块内原样保留');
  });

  it('splitFrontmatter / updateFrontmatterFields / joinFrontmatter 保留未知字段并转义含冒号标题', () => {
    const raw = '---\ntitle: 旧标题\nhide_title: true\nstage: give\n---\n\n# 正文\n';
    const updated = updateFrontmatterFields(raw, {title: '新标题: 含冒号', status: 'verified'});
    expect(updated).toContain('hide_title: true');
    expect(updated).toContain('title: "新标题: 含冒号"');
    expect(updated).toContain('status: verified');
    const {frontmatterBlock, body} = splitFrontmatter(updated);
    expect(joinFrontmatter(frontmatterBlock, `${body}第二行`)).toContain('第二行');
  });

  it('预览区开启 breaks: true，单回车渲染为 <br>', () => {
    const html = previewMarked.parse('第一行\n第二行', {async: false}) as string;
    expect(html).toContain('<br>');
  });

  it('未保存修改切换文档时弹出防丢稿确认条', async () => {
    const getDocSpy = vi.spyOn(studioApi, 'getDoc').mockImplementation(async docId => ({
      docId,
      ext: '.md',
      raw: `---\ntitle: ${docId}\n---\n\n正文内容\n`,
      sha: 'sha-1',
      source: null,
      sourcePublic: true,
      hasMdxComponents: false,
      protectedAnchors: [],
    }));

    render(<TreeDocsView state={MOCK_STATE} onReload={vi.fn(async () => {})} onStatus={vi.fn()} />);

    const editor = await screen.findByTestId('milkdown-editor');
    fireEvent.change(editor, {target: {value: '正文内容（已修改）'}});

    fireEvent.click(screen.getByRole('button', {name: '安装'}));
    await waitFor(() => {
      expect(screen.getByTestId('unsaved-switch-guard')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', {name: '继续编辑'}));
    expect(screen.queryByTestId('unsaved-switch-guard')).toBeNull();

    getDocSpy.mockRestore();
  });

  it('splitEditableDocument / updateDocumentTitle 支持 handbook.mdx 壳层剥离、log.mdx 源码回退与无 frontmatter 文档标题直编', () => {
    const handbookMdx = [
      '---',
      'title: 这本手册怎么读',
      'hide_title: true',
      '---',
      '',
      "import CopyPage from '@site/src/components/CopyPage';",
      '',
      '<CopyPage>',
      '',
      '# 这本手册怎么读',
      '',
      '</CopyPage>',
      '第一段正文。',
      '',
    ].join('\n');

    const hb = splitEditableDocument(handbookMdx, '.mdx');
    expect(hb.canUseWysiwyg).toBe(true);
    expect(hb.title).toBe('这本手册怎么读');
    expect(hb.editorBody.trim()).toBe('第一段正文。');

    const hbEdited = reassembleEditableDocument(hb, '改后的正文。');
    expect(hbEdited).toContain("import CopyPage from '@site/src/components/CopyPage';");
    expect(hbEdited).toContain('<CopyPage>');
    expect(hbEdited).toContain('改后的正文。');

    const hbRetitled = updateDocumentTitle(handbookMdx, '.mdx', '新手册标题');
    expect(hbRetitled).toContain('title: 新手册标题');
    expect(hbRetitled).toContain('# 新手册标题');

    const logMdx = [
      '---',
      'title: 日志',
      '---',
      '',
      "import ContentLog from '@site/src/components/ContentLog';",
      "import CopyPage from '@site/src/components/CopyPage';",
      '',
      '<CopyPage>',
      '',
      '# 日志',
      '',
      '</CopyPage>',
      '',
      '<ContentLog />',
      '',
    ].join('\n');
    const logParts = splitEditableDocument(logMdx, '.mdx');
    expect(logParts.canUseWysiwyg).toBe(true);
    const logReassembled = reassembleEditableDocument(logParts, '');
    expect(logReassembled).toContain('<ContentLog />');
    expect(logReassembled).toContain("import ContentLog from '@site/src/components/ContentLog';");

    const infoMd = '# 信息\n\n拟建设子栏。\n';
    const info = splitEditableDocument(infoMd, '.md');
    expect(info.canUseWysiwyg).toBe(true);
    expect(info.title).toBe('信息');
    expect(info.editorBody.trim()).toBe('拟建设子栏。');
    expect(updateDocumentTitle(infoMd, '.md', '情报中心')).toContain('# 情报中心');
  });

  it('新建页面留空 slug 时自动生成合法 slug，零摩擦直接创建', async () => {
    const getDocSpy = vi.spyOn(studioApi, 'getDoc').mockResolvedValue({
      docId: 'first-task',
      ext: '.md',
      raw: '# 标题\n\n正文\n',
      sha: 's1',
      source: null,
      sourcePublic: true,
      hasMdxComponents: false,
      protectedAnchors: [],
    });
    const mutateSpy = vi.spyOn(studioApi, 'mutate').mockResolvedValue({
      mode: 'commit',
      commitSha: '9999999',
      checksUrl: 'https://github.com/AdgaiWalker/make-ai-work-for-you/actions',
    });

    render(<TreeDocsView state={MOCK_STATE} onReload={vi.fn(async () => {})} onStatus={vi.fn()} />);
    await waitFor(() => expect(getDocSpy).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', {name: '新建页面'}));
    fireEvent.change(screen.getByLabelText('页面标题'), {target: {value: '灵感随手记'}});
    fireEvent.click(screen.getByRole('button', {name: '创建'}));

    await waitFor(() => {
      expect(mutateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          confirm: true,
          action: 'create_doc',
          title: '灵感随手记',
          docId: expect.stringMatching(/^p-\d{8}-[a-z0-9]{4}$/),
        }),
      );
    });

    getDocSpy.mockRestore();
    mutateSpy.mockRestore();
  });

  it('真实反例 #1 与 #2 属性回归：嵌套围栏不吞正文、标题含 $$/$&/冒号往返恒等', () => {
    // 反例 #1：````markdown 内嵌 ``` 与 JSX 组件不得被拆进 suffix
    const nestedFenceMdx = [
      '---',
      'title: 示例',
      '---',
      '',
      "import CopyPage from '@site/src/components/CopyPage';",
      '',
      '<CopyPage>',
      '',
      '# 示例',
      '',
      '</CopyPage>',
      '',
      '````markdown',
      '```',
      '<FakeComponent />',
      '```',
      '````',
      '',
      '围栏后的真实正文。',
      '',
    ].join('\n');
    const parsed = splitEditableDocument(nestedFenceMdx, '.mdx');
    expect(parsed.canUseWysiwyg).toBe(true);
    expect(parsed.suffix).toBe('');
    expect(parsed.editorBody).toContain('围栏后的真实正文。');

    // 反例 #2：标题含 $$ / $& / 冒号 / 引号往返恒等
    const baseMd = '---\ntitle: 旧标题\n---\n\n# 旧标题\n\n正文内容。\n';
    for (const trickyTitle of ['成本 $$10', '引用 $& 原文', 'A: B "C"', '普通中文标题']) {
      const updated = updateDocumentTitle(baseMd, '.md', trickyTitle);
      const reparsed = splitEditableDocument(updated, '.md');
      expect(reparsed.title).toBe(trickyTitle);
      expect(reparsed.editorBody.trim()).toBe('正文内容。');
    }
  });
});

describe('Goodloop Studio 交互墓碑防回退守卫 (TB-02 / TB-03 / TB-04)', () => {
  it('TB-03：未登录态主入口 #studio-primary-cta 始终可点击', async () => {
    setStoredSessionToken(null);
    const {container} = render(<App />);
    await waitFor(() => {
      const cta = container.querySelector('#studio-primary-cta') as HTMLButtonElement | null;
      expect(cta).not.toBeNull();
      expect(cta?.disabled).toBe(false);
    });
  });

  it('TB-02 / TB-04：文档与水流视图静息态隐藏搜索与建档表单，且所有 .studio-form 声明 noValidate', async () => {
    const getDocSpy = vi.spyOn(studioApi, 'getDoc').mockResolvedValue({
      docId: 'first-task',
      ext: '.md',
      raw: '# 标题\n\n正文\n',
      sha: 's1',
      source: null,
      sourcePublic: true,
      hasMdxComponents: false,
      protectedAnchors: [],
    });
    const scanSpy = vi.spyOn(studioApi, 'scanStreams').mockResolvedValue({
      streams: [],
      newItems: [],
      updatedItems: [],
      withdrawnItems: [],
      errors: [],
    });

    const docsView = render(<TreeDocsView state={MOCK_STATE} onReload={vi.fn(async () => {})} onStatus={vi.fn()} />);
    await waitFor(() => expect(getDocSpy).toHaveBeenCalled());

    const docsSearch = docsView.container.querySelector('.inline-search') as HTMLElement | null;
    const docsCreator = docsView.container.querySelector('.inline-creator') as HTMLElement | null;
    expect(docsSearch?.hidden).toBe(true);
    expect(docsCreator?.hidden).toBe(true);
    for (const form of docsView.container.querySelectorAll('form.studio-form')) {
      expect((form as HTMLFormElement).noValidate).toBe(true);
    }
    docsView.unmount();

    const streamsView = render(
      <StreamsInboxView state={MOCK_STATE} onReload={vi.fn(async () => {})} onSelectIngest={vi.fn()} onStatus={vi.fn()} />,
    );
    await waitFor(() => expect(scanSpy).toHaveBeenCalled());

    const streamsSearch = streamsView.container.querySelector('.inline-search') as HTMLElement | null;
    const streamsDrawer = streamsView.container.querySelector('.streams-drawer') as HTMLElement | null;
    expect(streamsSearch?.hidden).toBe(true);
    expect(streamsDrawer?.hidden).toBe(true);
    for (const form of streamsView.container.querySelectorAll('form.studio-form')) {
      expect((form as HTMLFormElement).noValidate).toBe(true);
    }

    getDocSpy.mockRestore();
    scanSpy.mockRestore();
  });

  it('DeploysView 展示近 14 天匿名读者信号、零命中选题雷达与待排查页面', async () => {
    const spy = vi.spyOn(studioApi, 'getTelemetrySummary').mockResolvedValue({
      days: 14,
      totals: {page_view: 42, copy_prompt: 9, search_zero_hit: 3, helpful: 4, broken: 1},
      topPages: [{key: '/start/handbook', count: 30}],
      topPrompts: [{key: '/start/handbook · 首课派单模板', count: 9}],
      topZeroHits: [{key: 'mcp 部署', count: 3}],
      pageFeedback: [{path: '/start/tools', helpful: 4, broken: 1}],
    });

    render(<DeploysView state={MOCK_STATE} />);
    await waitFor(() => {
      expect(screen.getByText(/访问 42 · 复制 Prompt 9 · 零命中搜索 3 · 有用率 80%/)).toBeTruthy();
      expect(screen.getByText(/mcp 部署 · 3/)).toBeTruthy();
      expect(screen.getByText('/start/tools · 跑不通 1 / 有用 4')).toBeTruthy();
    });
    spy.mockRestore();
  });
});

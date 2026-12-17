import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import {
  analyzeStreamDrift,
  assertSafePublicHttpsUrl,
  checkProtectedAnchors,
  compileStreamArticleToRiverMd,
  isValidEmbedMessage,
  mapNonFencedLines,
  PROTECTED_ANCHORS,
  RIVER_EMBED_PROTOCOL_VERSION,
  validateMdxSyntax,
} from './index.ts';

test('compiler: 多级 H1 自动降级、Walker 视频转 HTML5 <video>、跨河内链自动重连与 XSS 清洗', () => {
  const raw = [
    '---',
    'title: 个人 BOT 技术栈',
    'visibility: public',
    '---',
    '',
    '承接自 [人机协作](https://www.iwalk.pro/posts/2026-11-19#core)。',
    '',
    '# 1、底座',
    '',
    '![DoraZoom 2026-12-14 084318](https://media.iwalk.pro/media/videos/abc.mp4#w=1920&h=1080&poster=https%3A%2F%2Fmedia.iwalk.pro%2Fp.webp)',
    '',
    '见 [[private-note|私密笔记]] 与 ![相对图](./img/demo.png#w=800)。',
    '',
    '<script>alert(1)</script><p onclick="evil()">安全段</p>',
  ].join('\n');

  const out = compileStreamArticleToRiverMd({
    title: '个人 BOT 技术栈',
    rawContent: raw,
    format: 'gfm',
    streamOrigin: 'https://www.iwalk.pro',
    riverConfluences: [
      {
        doc: 'human-ai-prod',
        streamId: 'iwalk',
        slug: '2026-11-19',
        sourceUrl: 'https://www.iwalk.pro/posts/2026-11-19',
      },
    ],
  });

  assert.equal(out.title, '个人 BOT 技术栈');
  // 顶层只有一个 # 个人 BOT 技术栈，正文 # 1、底座 已降级为 ## 1、底座
  const h1Lines = out.body.split('\n').filter(l => /^# /.test(l));
  assert.deepEqual(h1Lines, ['# 个人 BOT 技术栈']);
  assert(out.body.includes('## 1、底座'));
  assert.equal(out.stats.demotedHeadings, 1);

  // 跨河内链自动重写为大河站内路径并保留锚点
  assert(out.body.includes('(/start/human-ai-prod#core)'));
  assert.equal(out.stats.rewrittenCrossRiverLinks, 1);

  // Walker 私有视频转标准 HTML5 <video>
  assert(out.body.includes('<video controls playsinline preload="metadata" src="https://media.iwalk.pro/media/videos/abc.mp4"'));
  assert(out.body.includes('poster="https://media.iwalk.pro/p.webp"'));
  assert.equal(out.stats.convertedVideos, 1);

  // 相对图片绝对化并剥离 #w= 内部参数
  assert(out.body.includes('https://www.iwalk.pro/img/demo.png'));
  assert(!out.body.includes('#w=800'));

  // XSS 被清洗，未解析双链降为纯文本
  assert(!out.body.includes('<script>'));
  assert(!out.body.includes('onclick='));
  assert(!out.body.includes('[['));
  assert.equal(out.stats.unresolvedLinks, 1);
});

test('compiler: 保留段落内单行换行、不破坏代码块，并安全编译 Bilibili/YouTube 嵌入同时清洗恶意 iframe', () => {
  const raw = [
    '主人账号：手机号、微信',
    '基建：备用电源、云主机',
    '',
    '```ts',
    'const a = 1;',
    'const b = 2;',
    '```',
    '',
    'https://www.bilibili.com/video/BV193JS62EPF/?p=2&spm_id_from=333',
    '',
    '[YouTube 视频](https://youtu.be/dQw4w9WgXcQ)',
    '',
    '<iframe src="https://evil.example.com/x"></iframe>',
  ].join('\n');

  const out = compileStreamArticleToRiverMd({
    title: '媒体与换行测试',
    rawContent: raw,
    format: 'portable-markdown/v1',
    streamOrigin: 'https://www.iwalk.pro',
  });

  // 段落内单换行转为硬换行（\\\n），代码块保持原样
  assert(out.body.includes('主人账号：手机号、微信\\\n基建：备用电源、云主机'));
  assert(out.body.includes('const a = 1;\nconst b = 2;'));
  // Bilibili 与 YouTube 白名单安全嵌入（autoplay=0），恶意 iframe 被清除
  assert(out.body.includes('https://player.bilibili.com/player.html?bvid=BV193JS62EPF&amp;page=2&amp;high_quality=1&amp;danmaku=0&amp;autoplay=0'));
  assert(out.body.includes('[在 Bilibili 观看原视频](https://www.bilibili.com/video/BV193JS62EPF?p=2)'));
  assert(out.body.includes('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'));
  assert(!out.body.includes('evil.example.com'));
  assert.equal(out.stats.convertedVideos, 2);
});

test('compiler: 支持纯 HTML/RSS 外部博客导入并清洗恶意标签', () => {
  const html = '<h1>External Guide</h1><p>Read <a href="/intro">Intro</a></p><script>steal()</script>';
  const out = compileStreamArticleToRiverMd({
    title: 'External Guide',
    rawContent: html,
    format: 'html',
    streamOrigin: 'https://alice.example.com',
  });
  assert(out.body.startsWith('# External Guide'));
  assert(out.body.includes('https://alice.example.com/intro'));
  assert(!out.body.includes('steal()'));
});

test('compiler: 透传白名单提示词页元信息并保留 prompt 代码围栏，无元信息时输出保持纯净', () => {
  const rawWithMeta = [
    '---',
    'title: 跨领域拆解提示词',
    'stage: give',
    'kind: prompt',
    'status: verified',
    'tested_on: 任意 AI',
    'cost: 0 元 · 10 分钟',
    'secret: should-not-leak',
    '---',
    '',
    '```prompt title="复制到任意 AI"',
    '帮我找出这个领域的常量与变量。',
    '```',
  ].join('\n');

  const out = compileStreamArticleToRiverMd({
    title: '跨领域拆解提示词',
    rawContent: rawWithMeta,
    format: 'gfm',
    streamOrigin: 'https://www.iwalk.pro',
  });
  assert(out.markdown.includes('stage: give'));
  assert(out.markdown.includes('kind: prompt'));
  assert(out.markdown.includes('status: verified'));
  assert(out.markdown.includes('tested_on: 任意 AI'));
  assert(out.markdown.includes('cost: 0 元 · 10 分钟'));
  assert(!out.markdown.includes('should-not-leak'));
  assert(out.markdown.includes('```prompt title="复制到任意 AI"'));
  assert(out.markdown.includes('帮我找出这个领域的常量与变量。'));

  const plainOut = compileStreamArticleToRiverMd({
    title: '纯文章',
    rawContent: '---\ntitle: 纯文章\nstage: invalid\n---\n\n正文。',
    format: 'gfm',
    streamOrigin: 'https://www.iwalk.pro',
  });
  assert(plainOut.markdown.startsWith('---\ntitle: 纯文章\n---\n\n'));
});

test('compiler 属性测试：任意多 H1 正文经编译后恒有且仅有一个顶层 H1', () => {
  fc.assert(
    fc.property(
      fc.array(fc.stringMatching(/^[A-Za-z0-9]{2,12}$/), {minLength: 1, maxLength: 5}),
      headings => {
        const body = headings.map(h => `# ${h}\n\nParagraph ${h}`).join('\n\n');
        const out = compileStreamArticleToRiverMd({
          title: 'Root Title',
          rawContent: body,
          format: 'gfm',
          streamOrigin: 'https://example.org',
        });
        const h1s = out.body.split('\n').filter(l => /^# /.test(l));
        assert.deepEqual(h1s, ['# Root Title']);
      },
    ),
    {seed: 20261214, numRuns: 50},
  );
});

test('ssrf: 拒绝非 HTTPS、localhost、私网 IP、云元数据段与内嵌凭据，放行公网 HTTPS', () => {
  for (const bad of [
    'http://www.iwalk.pro/.well-known/river.json',
    'https://localhost/river.json',
    'https://127.0.0.1/river.json',
    'https://10.0.0.1/river.json',
    'https://172.16.0.5/river.json',
    'https://192.168.1.1/river.json',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/river.json',
    'https://user:pass@www.iwalk.pro/river.json',
    'file:///etc/passwd',
  ]) {
    assert.throws(() => assertSafePublicHttpsUrl(bad), `should reject ${bad}`);
  }
  assert.equal(
    assertSafePublicHttpsUrl('https://www.iwalk.pro/.well-known/river.json').hostname,
    'www.iwalk.pro',
  );
});

test('preflight: MDX 语法预检与受保护锚点守恒（verify-site 对齐）', () => {
  assert.equal(validateMdxSyntax("import CopyPrompt from '@site/src/components/CopyPrompt';\n\n# Hello\n\n<CopyPrompt name=\"a\" />\n").ok, true);
  const missingImport = validateMdxSyntax('# Hello\n\n<CopyPage>\n\n# 标题\n\n</CopyPage>\n');
  assert.equal(missingImport.ok, false);
  assert.match(missingImport.errors[0]?.message ?? '', /缺少组件导入：CopyPage/);
  assert.equal(validateMdxSyntax('# Broken\n\n<CopyPrompt name="a"\n').ok, false);

  const okFirstTask = PROTECTED_ANCHORS['first-task']!.map(a => `## Section {/* ${a} */}`).join('\n\n');
  assert.equal(checkProtectedAnchors('first-task', okFirstTask).ok, true);

  const missingAssign = checkProtectedAnchors('first-task', '## Only {/* #review */}');
  assert.equal(missingAssign.ok, false);
  assert(missingAssign.missing.includes('#assign'));
});

test('preflight 属性测试：CommonMark 嵌套围栏（```` 内嵌 ``` 或 ~~~ 内嵌 ```）内部零篡改', () => {
  fc.assert(
    fc.property(
      fc.constantFrom('`', '~'),
      fc.integer({min: 4, max: 6}),
      fc.stringMatching(/^[A-Za-z0-9]{1,12}$/),
      fc.stringMatching(/^[A-Za-z0-9]{1,12}$/),
      (ch, len, innerToken, outerToken) => {
        const outerFence = ch.repeat(len);
        const innerFence = ch === '`' ? '```' : '~~~';
        const raw = [
          outerToken,
          `${outerFence}markdown`,
          innerFence,
          `<${innerToken} />`,
          innerFence,
          outerFence,
          outerToken,
        ].join('\n');
        const transformed = mapNonFencedLines(raw, l => (l === outerToken ? `${l}_OUT` : l.replace(innerToken, 'CORRUPTED')));
        assert(transformed.includes(`<${innerToken} />`), '嵌套围栏内文本不得被修改');
        assert(!transformed.includes('CORRUPTED'), '围栏内不得触发外部转换');
        assert.equal(transformed.split('\n')[0], `${outerToken}_OUT`);
      },
    ),
    {seed: 20261217, numRuns: 60},
  );
});

test('preflight 属性测试：MDX 大写 JSX 组件缺失 import 100% 拦截，合法 import 零误报', () => {
  fc.assert(
    fc.property(
      fc.stringMatching(/^[A-Z][A-Za-z0-9]{2,10}$/),
      fc.constantFrom('default', 'named', 'alias', 'namespace', 'missing'),
      (comp, mode) => {
        const importLine =
          mode === 'default'
            ? `import ${comp} from './c';`
            : mode === 'named'
              ? `import {${comp}} from './c';`
              : mode === 'alias'
                ? `import {Orig as ${comp}} from './c';`
                : mode === 'namespace'
                  ? `import * as ${comp} from './c';`
                  : '';
        const tag = mode === 'namespace' ? `<${comp}.Item />` : `<${comp} />`;
        const doc = `${importLine}\n\n# Title\n\n${tag}\n`;
        const res = validateMdxSyntax(doc);
        if (mode === 'missing') {
          assert.equal(res.ok, false);
          assert(res.errors.some(e => e.message.includes(`缺少组件导入：${comp}`)));
        } else {
          assert.equal(res.ok, true, `mode=${mode} comp=${comp} should pass`);
        }
      },
    ),
    {seed: 20261218, numRuns: 60},
  );
});

test('ssrf 属性测试：任意私网 IPv4 / 环回 / 链路本地 / 非 HTTPS 地址 100% 拦截', () => {
  fc.assert(
    fc.property(
      fc.oneof(
        fc.tuple(fc.constant(10), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255})),
        fc.tuple(fc.constant(127), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255})),
        fc.tuple(fc.constant(172), fc.integer({min: 16, max: 31}), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255})),
        fc.tuple(fc.constant(192), fc.constant(168), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255})),
        fc.tuple(fc.constant(169), fc.constant(254), fc.integer({min: 0, max: 255}), fc.integer({min: 0, max: 255})),
      ),
      ([a, b, c, d]) => {
        assert.throws(() => assertSafePublicHttpsUrl(`https://${a}.${b}.${c}.${d}/river.json`));
      },
    ),
    {seed: 20261219, numRuns: 80},
  );
});

test('drift & embed-protocol: 正确分类新增/更新/撤回并校验 postMessage 契约', () => {
  const report = analyzeStreamDrift({
    stream: {id: 'iwalk', name: 'Walker · Dora'},
    manifest: {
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
          slug: 'new-post',
          title: '新文章',
          summary: 's',
          url: 'https://www.iwalk.pro/posts/new-post',
          rawMdUrl: 'https://www.iwalk.pro/posts/new-post/index.md',
          sha256: 'sha256:' + 'a'.repeat(64),
          lang: 'zh-CN',
          date: '2026-12-14',
          updated: '2026-12-14',
          tags: [],
          citable: true,
        },
        {
          slug: 'updated-post',
          title: '已更新',
          summary: 's',
          url: 'https://www.iwalk.pro/posts/updated-post',
          rawMdUrl: 'https://www.iwalk.pro/posts/updated-post/index.md',
          sha256: 'sha256:' + 'b'.repeat(64),
          lang: 'zh-CN',
          date: '2026-12-14',
          updated: '2026-12-14',
          tags: [],
          citable: true,
        },
      ],
    },
    slots: [
      {doc: 'updated-post', groupId: 'tools', groupTitle: '工具', source: 'iwalk:updated-post', sourceSha256: 'sha256:' + '1'.repeat(64)},
      {doc: 'removed-upstream', groupId: 'tools', groupTitle: '工具', source: 'iwalk:removed-upstream'},
      {doc: 'private-kept', groupId: 'tools', groupTitle: '工具', source: 'iwalk:private-kept', sourcePublic: false},
    ],
  });

  assert.equal(report.newItems.length, 1);
  assert.equal(report.newItems[0]?.slug, 'new-post');
  assert.equal(report.updatedItems.length, 1);
  assert.equal(report.updatedItems[0]?.doc, 'updated-post');
  assert.equal(report.withdrawnItems.length, 1);
  assert.equal(report.withdrawnItems[0]?.doc, 'removed-upstream');

  assert.equal(
    isValidEmbedMessage({
      protocol: RIVER_EMBED_PROTOCOL_VERSION,
      type: 'river:ready',
      riverId: 'goodloop',
      capabilities: ['edit', 'ingest', 'pr'],
    }),
    true,
  );
  assert.equal(isValidEmbedMessage({protocol: 'other', type: 'river:ready'}), false);
});

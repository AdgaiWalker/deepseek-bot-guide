import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {projectArticle} from '../plugins/knowledge/search.ts';
import {
  extractDocMeta,
  extractPromptTitle,
  isPromptFenceClassName,
} from '../src/knowledge/prompt-meta.ts';
import {clipboardMarkdown} from '../src/knowledge/public.ts';
import {articleMarkdown} from './article-markdown.mts';

test('prompt-meta: 白名单提取文档元信息并解析 prompt 围栏标题', () => {
  assert.equal(extractDocMeta(null), null);
  assert.equal(extractDocMeta({title: '普通文档', hide_title: true}), null);
  assert.equal(
    extractDocMeta({stage: 'invalid', kind: 'unknown', status: 'bogus', tested_on: '   ', cost: ''}),
    null,
  );

  assert.deepEqual(
    extractDocMeta({
      stage: 'give',
      kind: 'prompt',
      status: 'verified',
      tested_on: '任意 AI',
      cost: '0 元 · 10 分钟',
      ignored: 'secret',
    }),
    {
      stage: 'give',
      kind: 'prompt',
      status: 'verified',
      testedOn: '任意 AI',
      cost: '0 元 · 10 分钟',
    },
  );

  assert.equal(isPromptFenceClassName('language-prompt'), true);
  assert.equal(isPromptFenceClassName('prism-code language-prompt'), true);
  assert.equal(isPromptFenceClassName('language-markdown'), false);
  assert.equal(isPromptFenceClassName(undefined), false);

  assert.equal(extractPromptTitle({title: '直接用'}), '直接用');
  assert.equal(extractPromptTitle({metastring: 'title="复制到任意 AI 对话框"'}), '复制到任意 AI 对话框');
  assert.equal(extractPromptTitle({metastring: "title='单引号标题'"}), '单引号标题');
  assert.equal(extractPromptTitle({metastring: '{1-3}'}), null);
});

test('纯 Markdown 中的 prompt 围栏在 AI 原文导出、整页复制与搜索索引中完整保留', async () => {
  const promptBody = '请先问我当前卡在哪一步，再给出一个 10 分钟内可验证的小实验。';
  const fence = ['```prompt title="测试提示词"', promptBody, '```'].join('\n');
  const source = [
    '---',
    'title: 提示词框架测试',
    'stage: give',
    'kind: prompt',
    'cost: 0 元',
    'tested_on: 任意 AI',
    '---',
    '',
    '# 提示词框架测试',
    '',
    '## 直接复制给 AI 用',
    '',
    fence,
    '',
  ].join('\n');

  const {markdown, search} = await projectArticle(
    source,
    '提示词框架测试',
    '/start/prompt-demo',
    'md',
    {},
    body => body,
    'detect',
  );
  assert(markdown.includes(fence), 'projectArticle 必须原样保留 prompt 围栏');
  assert(articleMarkdown(source, '提示词框架测试', {}).includes(fence));
  assert(clipboardMarkdown(markdown, 'https://goodloop.si').includes(fence));
  assert(
    search.some(record => record.text.includes('10 分钟内可验证的小实验')),
    '搜索索引应覆盖 prompt 围栏内的正文',
  );
});

test('6 个非默认语言包均包含提示词框架界面文案与三个空框架分组译文', () => {
  const requiredCodeKeys = [
    'copyPage.hint',
    'promptBlock.defaultTitle',
    'promptBlock.copy',
    'promptBlock.copiedHint',
    'docMeta.stage.give',
    'docMeta.stage.grow',
    'docMeta.stage.co-create',
    'docMeta.kind.prompt',
    'docMeta.kind.tool',
    'docMeta.kind.material',
    'docMeta.kind.problem',
    'docMeta.status.verified',
    'docMeta.status.draft',
    'docMeta.status.testing',
    'docMeta.status.archived',
  ];
  const requiredCategoryKeys = [
    'sidebar.guide.category.先用上',
    'sidebar.guide.category.工具与工作流',
    'sidebar.guide.category.一起解',
  ];

  for (const locale of ['zh-Hant', 'en', 'ja', 'ko', 'es', 'pt-BR']) {
    const codeDict = JSON.parse(
      readFileSync(new URL(`../i18n/${locale}/code.json`, import.meta.url), 'utf8'),
    ) as Record<string, {message?: string}>;
    for (const key of requiredCodeKeys) {
      assert(
        typeof codeDict[key]?.message === 'string' && codeDict[key]!.message!.trim().length > 0,
        `${locale}/code.json 缺少 ${key}`,
      );
    }

    const currentDict = JSON.parse(
      readFileSync(new URL(`../i18n/${locale}/docusaurus-plugin-content-docs/current.json`, import.meta.url), 'utf8'),
    ) as Record<string, {message?: string}>;
    for (const key of requiredCategoryKeys) {
      assert(
        typeof currentDict[key]?.message === 'string' && currentDict[key]!.message!.trim().length > 0,
        `${locale}/docusaurus-plugin-content-docs/current.json 缺少 ${key}`,
      );
    }
  }
});

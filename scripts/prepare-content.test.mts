import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test, {type TestContext} from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const generator = join('scripts', 'prepare-content.mts');
type Transform = (markdown: string) => string;

function fixture(t: TestContext, advancedDirectory = '') {
  const dir = mkdtempSync(join(tmpdir(), 'ds-bot-content-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'scripts'));
  cpSync(join(root, generator), join(dir, generator));
  cpSync(join(root, 'content'), join(dir, 'content'), {recursive: true});
  mkdirSync(join(dir, 'docs'));
  for (const name of ['install.mdx', 'first-task.mdx', 'log.mdx', 'review-bot.mdx']) {
    cpSync(join(root, 'docs', name), join(dir, 'docs', name));
  }
  mkdirSync(join(dir, 'docs', advancedDirectory), {recursive: true});
  cpSync(join(root, 'docs/advanced.mdx'), join(dir, 'docs', advancedDirectory, 'advanced.mdx'));
  return {
    run: () => spawnSync(process.execPath, [generator], {cwd: dir, encoding: 'utf8'}),
    read: (path: string) => readFileSync(join(dir, path), 'utf8'),
    edit(path: string, transform: Transform) {
      const file = join(dir, path);
      writeFileSync(file, transform(readFileSync(file, 'utf8')));
    },
  };
}

test('每个公开文件与组件正文一致且可重复生成', t => {
  const f = fixture(t);
  let firstRun: Record<string, string> | undefined;
  for (let i = 0; i < 2; i++) {
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const data: Record<string, string> = JSON.parse(f.read('src/generated/tasks.json'));
    assert.equal(Object.keys(data).length, 4);
    for (const [name, value] of Object.entries(data)) assert.equal(f.read(`static/tasks/${name}.md`), value);
    assert.match(data['first-assignment'], /预期材料为 A、B、C/);
    assert.doesNotMatch(data['first-assignment'], /\{\{/);
    assert.doesNotMatch(data['compare-sources'], /三份资料|A、B、C/);
    for (const name of ['first-assignment', 'compare-sources']) {
      assert.match(data[name], /只用公开或脱敏材料。请勿提供、索要或转述明文密码、API 密钥、私钥或验证码。/);
    }
    const pages: Record<string, string> = JSON.parse(f.read('src/generated/doc-pages.json'));
    assert.match(pages.install, /^# 安装指引\n/);
    assert.match(pages.install, /## 确认能收到回复\n/);
    assert.match(pages.install, /\]\(https:\/\/goodloop\.si\/start\/first-task\)/);
    assert.match(pages['first-task'], /^# 对照三份资料，做一个决定\n/);
    assert.match(pages['first-task'], /### 查看示范交付\n/);
    for (const name of ['first-assignment', 'compare-sources', 'review-checklist']) {
      assert.ok(pages['first-task'].includes(data[name].replace(/^# 验收清单\n/m, '').trim()));
    }
    for (const page of Object.values(pages)) {
      assert.doesNotMatch(page, /<\/?(?:CopyPage|CopyPrompt|ReviewChecklist|details|summary)\b|\{\/\*/);
    }
    if (i === 0) firstRun = data;
    else assert.deepEqual(data, firstRun);
  }
});

test('新案例生成交接 Prompt，并在整页复制中保留可解析的关系区位置', t => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const pages: Record<string, string> = JSON.parse(f.read('src/generated/doc-pages.json'));
  assert.ok(pages.advanced.includes(f.read('static/tasks/review-handoff.md').trim()));
  assert.match(pages.log, /<!-- diybot-knowledge:log -->/);
  assert.match(pages['review-bot'], /<!-- diybot-knowledge:recipe -->/);
  assert.doesNotMatch(pages.log + pages['review-bot'], /<KnowledgeLinks\b/);
});

test('移入多级目录的文档仍生成整页正文和交接 Prompt', t => {
  const f = fixture(t, 'qa/tutorials');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const pages: Record<string, string> = JSON.parse(f.read('src/generated/doc-pages.json'));
  assert.equal(Object.hasOwn(pages, 'advanced'), false);
  assert.match(pages['qa/tutorials/advanced'], /^# 高手\n/);
  assert.ok(pages['qa/tutorials/advanced'].includes(f.read('static/tasks/review-handoff.md').trim()));
});

const invalidCases: Array<[name: string, file: string, transform: Transform, expected: RegExp]> = [
  ['缺必填字段', 'content/first-case.md', s => s.replace('## 决定', '## 决定缺失'), /必填字段 决定/],
  ['少一份资料', 'content/first-case.md', s => s.split('## 资料 C')[0], /三份非空/],
  ['来源编号重复', 'content/first-case.md', s => s.replace('## 资料 C', '## 资料 B'), /重复章节或来源编号 资料 B/],
  ['残留占位符', 'content/compare-sources.md', s => s + '\n{{unknown}}\n', /未替换的占位符/],
];
for (const [name, file, transform, expected] of invalidCases) {
  test(name, t => {
    const f = fixture(t);
    f.edit(file, transform);
    const result = f.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, expected);
  });
}

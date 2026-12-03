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

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'ds-bot-content-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'scripts'));
  cpSync(join(root, generator), join(dir, generator));
  cpSync(join(root, 'content'), join(dir, 'content'), {recursive: true});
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
    assert.equal(Object.keys(data).length, 3);
    for (const [name, value] of Object.entries(data)) assert.equal(f.read(`static/tasks/${name}.md`), value);
    assert.match(data['first-assignment'], /预期材料为 A、B、C/);
    assert.doesNotMatch(data['first-assignment'], /\{\{/);
    assert.doesNotMatch(data['compare-sources'], /三份资料|A、B、C/);
    if (i === 0) firstRun = data;
    else assert.deepEqual(data, firstRun);
  }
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

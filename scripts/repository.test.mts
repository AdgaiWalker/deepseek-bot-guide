import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {handbookGroup} from '../src/handbook-navigation.ts';

test('当前文件的 README 相对链接可用', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0');
  for (const file of tracked.filter(file => /(?:^|\/)README\.md$/i.test(file) && existsSync(file))) {
    const markdown = readFileSync(file, 'utf8').replace(/^```[^]*?^```[^\n]*$/gm, '');
    for (const [, href] of markdown.matchAll(/\]\(<?(\.{1,2}\/[^\s>#)]+)>?(?:#[^\s)]+)?\)/g)) {
      assert(existsSync(resolve(file, '..', decodeURI(href))), `${file} 指向缺失的文件 ${href}`);
    }
  }
});

test('生成的站点文件和依赖不进入 Git', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0');
  assert.deepEqual(tracked.filter(file => /^(?:build|\.docusaurus|node_modules|src\/generated|static\/tasks)\//.test(file)), []);
});

test('顶栏栏目按侧栏的文档身份高亮，支持嵌套文件和子目录', () => {
  assert.equal(handbookGroup('install'), '入门');
  assert.equal(handbookGroup('review-bot'), '高手');
  assert.equal(handbookGroup('tools'), undefined);
  assert.equal(handbookGroup('diagnostics/no-reply', [{
    label: '入门',
    items: [{type: 'category', items: [{type: 'doc', id: 'diagnostics/no-reply'}]}],
  }]), '入门');
});

const sessionModelAction = /在主\s*Bot\s*的会话中选用|新建会话[，,]\s*选中[^。；\n]{0,24}模型/;
const pinnedSource = /\]\(https:\/\/github\.com\/Fei-Craft\/DS-Bot\/blob\/[0-9a-f]{40}\//i;

function unsourcedSessionModelActions(markdown: string) {
  return markdown.split(/\r?\n/).filter(line => sessionModelAction.test(line) && !pinnedSource.test(line));
}

test('排查教程提到会话内选模型时提供固定版本依据', () => {
  const observed = ['并在主 Bot 的会话中选用它。', '新建会话，选中刚核对的模型。'];
  assert.deepEqual(unsourcedSessionModelActions(observed.join('\n')), observed);
  assert.deepEqual(unsourcedSessionModelActions('回到主 Bot，发送一条短消息。'), []);
  const folder = new URL('../docs/diagnostics/', import.meta.url);
  if (!existsSync(folder)) return;
  for (const file of readdirSync(folder, {encoding: 'utf8', recursive: true}).filter(file => /\.mdx?$/.test(file))) {
    assert.deepEqual(unsourcedSessionModelActions(readFileSync(new URL(file, folder), 'utf8')), [], file);
  }
});

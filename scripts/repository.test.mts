import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';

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

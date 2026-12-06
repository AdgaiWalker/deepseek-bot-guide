import assert from 'node:assert/strict';
import test from 'node:test';
import {createSiteSearch, matchExcerpt, matchParts} from '../src/knowledge/site-search.ts';

const heading = {href: '/start/advanced#review-handoff', title: '高手', section: '交接 Prompt',
  parents: ['复核工作'], text: '核对原始出处及验收标准。'};
const file = {href: '/tasks/review-handoff.md', title: '执行复核的 Prompt', text: '核对交付文件。', file: true};
const search = createSiteSearch([heading, file]);

test('章节搜索支持前缀和拼写容错，并保留跳转位置与上级标题', () => {
  for (const query of ['交接 prom', '交接 promt']) {
    const hit = search(query)[0];
    assert.equal(hit.record.href, heading.href);
    assert.deepEqual(hit.record.parents, ['复核工作']);
    assert.ok(hit.terms.includes('prompt'));
  }
});

test('可以按中文正文定位章节并生成命中摘要', () => {
  const [hit] = search('原始出处');
  assert.equal(hit.record.href, heading.href);
  const excerpt = matchExcerpt('背景'.repeat(90) + hit.record.text, hit.terms);
  assert.ok(excerpt.startsWith('…'));
  assert.match(excerpt, /原始出处/);
  assert.deepEqual(matchParts('看 A+B 的资料', ['A+B']).filter(part => part.matched).map(part => part.text), ['A+B']);
});

test('结果有上限、地址唯一，摘要不会切断有效的代理对', () => {
  for (const size of [1, 15, 16, 17, 40]) {
    const find = createSiteSearch(Array.from({length: size}, (_, index) => ({
      href: `/start/s${index}`, title: 'Quartzviolet', text: 'A+B example',
    })));
    const results = find('quartzviolet');
    assert.equal(results.length, Math.min(size, 16));
    assert.equal(new Set(results.map(result => result.record.href)).size, results.length);
    assert.deepEqual(find('   '), []);
  }

  for (const count of [37, 38, 39, 100, 200]) {
    for (const prefix of ['', '空']) {
      const text = prefix + '🙂'.repeat(count) + ' A+B ' + '🙂'.repeat(100);
      const excerpt = matchExcerpt(text, ['A+B']);
      assert.doesNotMatch(excerpt, /\p{Surrogate}/u);
      const parts = matchParts(excerpt, ['A+B']);
      assert.equal(parts.map(part => part.text).join(''), excerpt);
      assert.deepEqual(parts.filter(part => part.matched).map(part => part.text), ['A+B']);
    }
  }
});

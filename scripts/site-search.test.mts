import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import {buildSearchCatalog, searchText} from '../plugins/knowledge/search.ts';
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

test('4e8ceb2 · 属性测试：预计算目录与动态排序等价，覆盖 NFKC、代理对、大小写及原型键', () => {
  const token = fc.constantFrom(
    '子目录', '目录', 'Prompt', 'prompt', 'Ｐｒｏｍｐｔ', 'ﬁle', 'file',
    'constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty',
    '𠮷文', 'e\u0301', 'é', 'ß', 'İ', 'A+B', 'v0.4.7', 'café', '日本語', '한국어', ' ', '\t', '。',
  );
  const textArb = fc.array(token, {minLength: 1, maxLength: 14}).map(parts => parts.join(' '));
  fc.assert(fc.property(
    fc.array(fc.record({title: textArb, section: fc.option(textArb, {nil: null}), text: textArb}),
      {minLength: 1, maxLength: 20}),
    fc.array(token, {minLength: 1, maxLength: 3}).map(parts => parts.join(' ')),
    (raw, query) => {
      const records = raw.map((r, i) => r.section === null
        ? {href: `/doc/${i}`, title: r.title, text: r.text}
        : {href: `/doc/${i}`, title: r.title, section: r.section, text: r.text});
      const catalog = buildSearchCatalog(records);
      assert(Object.keys(catalog.rankings).length <= 320);
      const fast = createSiteSearch(JSON.parse(JSON.stringify(catalog)));
      const slow = createSiteSearch(records);
      const hits = fast(query);
      assert.deepEqual(hits, slow(query));
      assert(hits.length <= 16);
      assert.equal(new Set(hits.map(h => h.record.href)).size, hits.length);
      for (const empty of ['', '   ', '\t\n', '...']) assert.deepEqual(fast(empty), []);
      for (const proto of ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
        assert.deepEqual(fast(proto), slow(proto));
      }
      for (const key of Object.keys(catalog.rankings).slice(0, 4)) {
        assert.deepEqual(fast(key), slow(key));
        assert.deepEqual(fast(`  ${key.toUpperCase()}  `), slow(`  ${key.toUpperCase()}  `));
      }
      if (records.length >= 2) {
        assert.throws(() => createSiteSearch([records[0], {...records[1], href: records[0].href}]), /重复搜索地址/);
      }
    },
  ), {seed: 488201, numRuns: 100});
});

test('4e8ceb2 · 属性测试：searchText 清除注释、表格分隔线与标记语法，保留可见词项', () => {
  const word = fc.stringMatching(/^[a-zA-Z0-9\u4e00-\u9fa5]{2,12}$/);
  fc.assert(fc.property(word, word, word, word, (a, b, c, d) => {
    const md = [
      `<!-- ${a} -->`,
      `# ${b}`,
      `| ${a} | ${b} |`,
      '| --- | :---: |',
      `| [${c}](https://example.test/${d}) | **${d}** |`,
      `- [x] ~~${c}~~ \`${b}\``,
      `> <span>${a}</span>`,
    ].join('\n');
    const out = searchText(md);
    assert.doesNotMatch(out, /<!--|-->|\||---|- \[[ x]\]|\*\*|~~|`|<span>|\s{2,}/);
    assert.equal(out, out.trim());
    assert(out.includes(a) && out.includes(b) && out.includes(c) && out.includes(d));
  }), {seed: 488202, numRuns: 80});
});

test('4e8ceb2 · 属性测试：matchParts 拼接恒等、正则元字符安全且摘要不破坏代理对或截断命中词', () => {
  const piece = fc.constantFrom('a', '中', '𠮷', '🙂', '𝓧', ' ', '。', '.', '!', '?', '+', '*', '(', ')', '[', ']', '$', '^', '\\');
  const body = fc.array(piece, {minLength: 0, maxLength: 140}).map(a => a.join(''));
  const term = fc.constantFrom('A+B', '𠮷文', '🙂', 'v1.2.3', '目录', '(x)[0]$1', 'a\\b', '测试。后', 'v1. 2', '测'.repeat(72));
  fc.assert(fc.property(body, body, term, (left, right, needle) => {
    const full = left + needle + right;
    const excerpt = matchExcerpt(full, [needle]);
    assert.doesNotMatch(excerpt, /\p{Surrogate}/u);
    const parts = matchParts(excerpt, [needle]);
    assert.equal(parts.map(p => p.text).join(''), excerpt);
    assert(parts.some(p => p.matched && p.text.toLowerCase() === needle.toLowerCase()));
  }), {
    seed: 488203, numRuns: 120,
    examples: [
      ['', '', '𠮷文'],
      ['空' + '🙂'.repeat(38), '🙂'.repeat(80), 'A+B'],
      ['', '', '测试。后'],
      ['hello ', ' world', 'v1. 2'],
      ['前'.repeat(30), '后'.repeat(30), '测'.repeat(72)],
    ],
  });
});

test('预构建倒排索引的首次线性模糊扫描、后续桶扫描与无缓存检索结果完全一致', () => {
  const word = fc.constantFrom('prompt', 'promt', 'propmt', 'hello', 'helo', 'world', 'word', '子目录', '目录', '交接', 'abcdefghij', 'abcdefghxx', 'a', 'ab', 'abc', 'abcd');
  const textArb = fc.array(word, {minLength: 1, maxLength: 12}).map(a => a.join(' '));
  fc.assert(fc.property(
    fc.array(fc.record({title: textArb, text: textArb}), {minLength: 1, maxLength: 24}),
    fc.array(word, {minLength: 1, maxLength: 3}).map(a => a.join(' ')),
    (raw, query) => {
      const records = raw.map((r, i) => ({href: `/p/${i}`, title: r.title, text: r.text}));
      const catalog = buildSearchCatalog(records);
      const fast = createSiteSearch(JSON.parse(JSON.stringify(catalog)));
      const slow = createSiteSearch(records);
      const first = fast(query);
      const second = fast(query); // exercises length-bucket fuzzy cache path
      assert.deepEqual(first, second);
      assert.deepEqual(first, slow(query));
      assert.deepEqual(slow(query), first);
    },
  ), {seed: 488205, numRuns: 100});
});

function exactLevenshtein(a: string, b: string) {
  const prev = Array.from({length: b.length + 1}, (_, j) => j);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1]);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

test('P0-3 · 回归与独立编辑距离预言机：长度 ≥ 256 词项无模 256 溢出，短长词模糊匹配与精确 DP 一致', () => {
  const docLong = 'a'.repeat(511) + 'x';
  const trapQuery = 'b'.repeat(256) + 'a'.repeat(255) + 'y';
  assert.equal(exactLevenshtein(docLong, trapQuery), 257);
  for (const source of [
    [{href: '/long', title: '0', text: docLong}],
    JSON.parse(JSON.stringify(buildSearchCatalog([{href: '/long', title: '0', text: docLong}]))),
  ]) {
    const find = createSiteSearch(source);
    // Test both 1st call (linear fuzzy scan) and 2nd call (length-bucket fuzzy scan)
    assert.deepEqual(find(trapQuery), []);
    assert.deepEqual(find(trapQuery), []);
    assert.deepEqual(find('b'.repeat(7) + 'a'.repeat(504) + 'x'), []);
    assert.equal(find('a'.repeat(511) + 'y').length, 1);
    assert.equal(find('b'.repeat(6) + 'a'.repeat(505) + 'x').length, 1);
  }
  for (const len of [256, 257, 300, 512]) {
    const find = createSiteSearch([{href: `/m${len}`, title: '0', text: 'a'.repeat(len)}]);
    assert.deepEqual(find('b'.repeat(len)), []);
    assert.deepEqual(find('b'.repeat(len)), []);
  }

  // Independent oracle over short tokens (lengths 1..10, covering maxDist=0,1,2 and la=3..7 pigeonhole filter)
  const shortWord = fc.stringMatching(/^[a-d]{1,10}$/);
  fc.assert(fc.property(shortWord, shortWord, (docWord, queryWord) => {
    const find = createSiteSearch([{href: '/s', title: '0', text: docWord}]);
    const maxDist = Math.min(6, Math.round(queryWord.length * 0.2));
    const expected = docWord.startsWith(queryWord) || (maxDist > 0 && exactLevenshtein(docWord, queryWord) <= maxDist);
    assert.equal(find(queryWord).length > 0, expected, `linear doc=${docWord} q=${queryWord}`);
    assert.equal(find(queryWord).length > 0, expected, `bucket doc=${docWord} q=${queryWord}`);
  }), {seed: 488206, numRuns: 200});

  // Independent oracle over long tokens (lengths > 260, exercising near-threshold edits and mod-256 wrap regions)
  fc.assert(fc.property(
    fc.integer({min: 261, max: 520}),
    fc.oneof(fc.integer({min: 0, max: 9}), fc.integer({min: 250, max: 264})),
    fc.integer({min: -7, max: 7}),
    (len, subs, delta) => {
      const docWord = 'a'.repeat(len);
      const qLen = Math.max(261, len + delta);
      const flips = Math.min(subs, qLen);
      const queryWord = 'b'.repeat(flips) + 'a'.repeat(qLen - flips);
      const find = createSiteSearch([{href: '/l', title: '0', text: docWord}]);
      const maxDist = Math.min(6, Math.round(queryWord.length * 0.2));
      const expected = docWord.startsWith(queryWord) || exactLevenshtein(docWord, queryWord) <= maxDist;
      assert.equal(find(queryWord).length > 0, expected, `linear len=${len} subs=${subs} delta=${delta}`);
      assert.equal(find(queryWord).length > 0, expected, `bucket len=${len} subs=${subs} delta=${delta}`);
    },
  ), {seed: 488207, numRuns: 80});
});

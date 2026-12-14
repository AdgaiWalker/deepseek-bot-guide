// Run against a built checkout. GOODLOOP_BASELINE may point to a second
// checkout with dependencies installed. All queries use the exact same corpus.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {Scene} from 'three';
import {buildSearchCatalog} from '../plugins/knowledge/search.ts';
import {createSiteSearch} from '../src/knowledge/site-search.ts';
import {createTerrain} from '../src/components/World/terrain.ts';
import {createLetters} from '../src/components/World/letters.ts';

const root = process.env.GOODLOOP_BASELINE;
const previous = name => import(pathToFileURL(resolve(root, 'src', name)).href);
const before = root && {
  search: (await previous('knowledge/site-search.ts')).createSiteSearch,
  terrain: (await previous('components/World/terrain.ts')).createTerrain,
  letters: (await previous('components/World/letters.ts')).createLetters,
};
const {search: records} = JSON.parse(readFileSync('.docusaurus/verify/zh-Hans.json', 'utf8'));
assert(records.length >= 10, 'run pnpm verify before benchmarking');
const start = performance.now();
const catalog = buildSearchCatalog(records);
const prepareMs = performance.now() - start;
const raw = JSON.stringify(records), packed = JSON.stringify(catalog);
console.log('Node', process.version, process.platform, process.arch, records.length, 'records');
console.log('offline catalog preparation', prepareMs.toFixed(2), 'ms', Object.keys(catalog.rankings).length, 'ranked terms');
console.log('catalog gzip bytes (records only / ranked)', gzipSync(raw).length, gzipSync(packed).length);

const terms = ['子目录','预设','微信','社群','证据','工作流','安装','自动化','新建','笔记','目录',
  '默认','原路径','资料','对照','确认','使用','工具','测试','Obsidian','Joplin','DS Bot','Agent',
  'prmpt','会改变选择的条件','foo','部署','abc','X','阅读'];
const find = createSiteSearch(catalog);
const reference = (before?.search ?? createSiteSearch)(records);
const corpus = new Set([...terms, ...Object.keys(catalog.rankings)]);
for (const q of corpus) assert.deepEqual(find(q), reference(q), q);
console.log(corpus.size, 'queries matched the reference including order, terms and content');

function measure(label, repeat, run, old) {
  function sample(fn) {
    let sum = 0;
    const begin = performance.now();
    for (let i = 0; i < repeat; i++) sum += fn(i);
    const time = (performance.now() - begin) * 1000 / repeat;
    assert(Number.isFinite(sum) && sum > 0, 'empty workload: ' + label);
    return {time, sum};
  }
  const median = times => times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
  const runs = [], baseline = [];
  // Exclude warm-up. Alternate order to avoid measuring the first implementation cold.
  run(0);
  old?.(0);
  for (let i = 0; i < 9; i++) {
    const earlier = old && i % 2 ? sample(old) : null;
    const current = sample(run);
    runs.push(current.time);
    if (old) {
      const prior = earlier ?? sample(old);
      assert.equal(prior.sum, current.sum, label);
      baseline.push(prior.time);
    }
  }
  const now = median(runs);
  console.log(label, old ? `${median(baseline).toFixed(3)} →` : '', now.toFixed(3), 'µs/op',
    old ? `(${(median(baseline) / now).toFixed(2)}×)` : '');
}

measure('first 子目录 / loaded data', 20, () => createSiteSearch(catalog)('子目录').length,
  before && (() => before.search(records)('子目录').length));
measure('first 子目录 / incl. JSON parse', 20, () => createSiteSearch(JSON.parse(packed))('子目录').length,
  before && (() => before.search(JSON.parse(raw))('子目录').length));
measure('first mixed / incl. JSON parse', terms.length, i => createSiteSearch(JSON.parse(packed))(terms[i]).length,
  before && (i => before.search(JSON.parse(raw))(terms[i]).length));
measure('warm mixed', 1500, i => find(terms[i % terms.length]).length,
  before && (i => reference(terms[i % terms.length]).length));

function terrain(create) {
  const scene = new Scene();
  create(scene);
  return scene.children.reduce((count, m) => count + m.count, 0);
}
const letters = create => create().children[0].geometry.attributes.position.count;
measure('terrain / repeat mount', 12, () => terrain(createTerrain), before && (() => terrain(before.terrain)));
measure('letters / repeat mount', 12, () => letters(createLetters), before && (() => letters(before.letters)));

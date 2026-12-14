import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import fc from 'fast-check';
import {Scene, Vector3, InstancedMesh} from 'three';
import {createGarden} from '../src/components/World/garden.ts';
import {addBloom, calendarDay, growGarden, skyForHour} from '../src/domain/landscape.ts';
import {checklistItems} from '../src/knowledge/checklist.ts';
import {compareUpdate} from '../src/knowledge/updates.ts';
import {maxBlooms, parseBackup, languages} from '../src/knowledge/records.ts';
import {createSiteSearch, matchExcerpt} from '../src/knowledge/site-search.ts';
import {searchText} from '../plugins/knowledge/search.ts';

test('按本地钟表切换五段天光，跨午夜仍为深夜', () => {
  assert.deepEqual([0, 4, 5, 7, 8, 15, 16, 18, 19, 22, 23].map(skyForHour),
    [4, 4, 3, 3, 0, 0, 1, 1, 2, 2, 4]);
  assert.equal(calendarDay(new Date(2026, 11, 14, 0)) - calendarDay(new Date(2026, 11, 13, 23, 59)), 1);
  fc.assert(fc.property(
    fc.integer({min: 1970, max: 2100}), fc.integer({min: 0, max: 11}), fc.integer({min: 1, max: 28}),
    fc.integer({min: 0, max: 23}), fc.integer({min: 0, max: 59}),
    (y, m, d, h, min) => {
      const noon = calendarDay(new Date(y, m, d, 12, 0));
      const same = calendarDay(new Date(y, m, d, h, min));
      const next = calendarDay(new Date(y, m, d + 1, 0, 0));
      assert.equal(same, noon);
      assert.equal(next - noon, 1);
    },
  ), {seed: 131226, numRuns: 100});
});

test('花园成长只向前，满园后沿用最近的花，不丢最早一朵', () => {
  const initial = {u: 0, v: 0.75, planted: 20200, stage: 0, sky: 1};
  const first = addBloom([], initial);
  assert.equal(first.next.length, 1);
  assert.equal(growGarden(first.next, 20201)[0].stage, 1);
  const clump = growGarden(first.next, 20203);
  assert.equal(clump[0].stage, 2);
  assert.equal(growGarden(clump, 19000)[0].stage, 2);
  const full = Array.from({length: maxBlooms}, (_, index) => ({...initial, u: index / maxBlooms}));
  const {next, index} = addBloom(full, {...initial, u: 0.53});
  assert.equal(index, 6);
  assert.deepEqual(next, full);
});

test('七个语言版本的清单必须非空，条数相同，空白或重复项不能通过', () => {
  const source = (locale: string) => readFileSync(new URL(
    `../${locale === 'zh-Hans' ? '' : 'i18n/' + locale + '/'}content/review-checklist.md`, import.meta.url), 'utf8');
  assert.equal(languages.length, 7);
  const expected = checklistItems(source(languages[0])).length;
  assert(expected > 0);
  for (const lang of languages) assert.equal(checklistItems(source(lang)).length, expected, lang);
  for (const bad of ['', '# 清单', '- [ ] a\n- [ ]   ', '- [ ] a\n- [ ] a', '- [ ]']) {
    assert.deepEqual(checklistItems(bad), []);
  }
  const item = fc.stringMatching(/^[a-zA-Z0-9\u4e00-\u9fa5]{1,20}$/);
  fc.assert(fc.property(fc.uniqueArray(item, {minLength: 1, maxLength: 12}), items => {
    const md = '# 清单\n' + items.map(text => `- [ ]  ${text}  `).join('\n');
    assert.deepEqual(checklistItems(md), items);
    assert.deepEqual(checklistItems(md + `\n- [ ] ${items[0]}`), []);
    assert.deepEqual(checklistItems(md + '\n- [ ]    '), []);
  }), {seed: 131227, numRuns: 100});
});

test('仅导入限定范围的数据，拒绝非本站记录和明显无效的位置', () => {
  const valid = {version: 1, theme: 'light', records: {reading: {doc: 'first-task', anchor: 'tools', fraction: 0.4}}};
  assert.deepEqual(parseBackup(JSON.stringify(valid)), valid);
  for (const records of [
    {reading: {...valid.records.reading, fraction: -1}}, {reading: {...valid.records.reading, doc: 'https://example.com'}},
    {checks: {version: 'obsolete', selected: [0]}}, {garden: [{}]}, {watch: {baseline: ''}},
    {search: 'query'}, {someOtherApp: {}}, {remember: true}, {sky: 2},
  ]) assert.equal(parseBackup(JSON.stringify({...valid, records})), undefined);
  assert.equal(parseBackup('bad json'), undefined);
  assert.equal(parseBackup(JSON.stringify({...valid, version: 2})), undefined);
});

test('团队预设更新必须同时匹配版本、范围、动作、来源及两份读回', () => {
  const entry = {topic: 'bot.review', version: 'v0.4.7', scope: '/start/information#team-agent-preset',
    source: 'https://example.org/releases', action: '/start/tools#verify-agent-preset', evidence: ['a', 'b']};
  const watch = {baseline: 'v0.4.6'};
  assert.equal(compareUpdate(entry, entry, watch), 'changed');
  assert.equal(compareUpdate(entry, entry, {baseline: 'v0.4.7'}), 'same');
  assert.equal(compareUpdate(entry, entry, {baseline: 'v0.4.10'}), 'unknown');
  for (const patch of [{topic: 'other'}, {source: ''}, {evidence: []}, {evidence: ['a', 'a']},
    {action: ''}, {scope: ''}, {version: 'v0.4.8'}]) {
    assert.equal(compareUpdate({...entry, ...patch}, entry, watch), 'unknown');
  }
  assert.equal(compareUpdate(null, entry, watch), 'unknown');
});

test('正文匹配优先保留中文词组，摘要不带 Markdown 表格边框', () => {
  const text = searchText('| 来源 | 原文 |\n| --- | --- |\n| A | 有子目录的项目 |');
  assert.doesNotMatch(text, /\||---/);
  const find = createSiteSearch([{href: '/one', title: '目录', text: '目录'},
    {href: '/two', title: '手册', text}]);
  const results = find('子目录');
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].terms, ['子目录']);
  assert.match(matchExcerpt(results[0].record.text, results[0].terms), /子目录/);
});

test('星花在三维落点停住 55 毫秒，再局部散开。减少动态时直接开花', () => {
  const scene = new Scene();
  const garden = createGarden(scene);
  const [plants, light] = scene.children;
  assert(plants instanceof InstancedMesh && light instanceof InstancedMesh);
  const coord = fc.double({min: -6, max: 6, noNaN: true});
  fc.assert(fc.property(coord, coord, fc.nat(4), fc.nat(2), fc.double({min: 0, max: 100, noNaN: true}),
    (x, z, sky, stage, t0) => {
      garden.clear();
      garden.plant(new Vector3(x - 1, 1, z - 1), new Vector3(x, 0, z), sky, t0, 0, stage);
      const frame = (dt: number) => {
        garden.update(t0 + dt, false, 0);
        return Array.from(light.instanceMatrix.array.slice(0, light.count * 16));
      };
      const inFlight = frame(0.5);
      const impact = frame(0.56);
      assert(impact.length > 0);
      assert.notDeepEqual(inFlight, impact);
      assert.deepEqual(frame(0.614), impact);
      assert.notDeepEqual(frame(0.616), impact);
      assert.equal(light.count, 13 + (stage === 2 ? 2 : 0));
      frame(1.4);
      assert(plants.visible && plants.count > 0);
      garden.clear();
      garden.plant(new Vector3(x - 1, 1, z - 1), new Vector3(x, 0, z), sky, t0, 0, stage);
      garden.update(t0 + 0.1, true, 0);
      assert(plants.visible && plants.count > 0);
      assert(light.count > 0 && light.count <= light.instanceMatrix.count);
    },
  ), {seed: 131228, numRuns: 40});
});

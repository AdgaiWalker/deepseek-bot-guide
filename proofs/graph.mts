import assert from 'node:assert/strict';
import {teamPreset} from '../content/knowledge/team-preset.ts';
import {buildKnowledge} from '../plugins/knowledge/graph.ts';

// Two objects for each role, four possible edges per relation. The oracle
// directly enumerates all 32 assignments to the five roles. It shares no
// indexing or join logic with the implementation.
const nodes = teamPreset.objects.flatMap(n => [n, {...n, id: n.id + '-other'}]);
const locations = new Map(nodes.map(n => [n.docId, '/start/' + n.docId]));
const edges = teamPreset.relations.flatMap(r => [0, 1, 2, 3].map(pair => ({
  kind: r.kind, id: r.id + '-' + pair,
  from: r.from + (pair & 2 ? '-other' : ''), to: r.to + (pair & 1 ? '-other' : ''),
})));
const bit = (relation: number, from: number, to: number) => 1 << (relation * 4 + from * 2 + to);
const paths = Array.from({length: 32}, (_, mask) => {
  const [u,s,b,p,t] = [0,1,2,3,4].map(i => mask >> i & 1);
  return {u, b, s, p, t, mask: bit(0,u,s) | bit(1,b,s) | bit(2,p,b) | bit(3,t,s)};
});
assert.deepEqual(teamPreset.relations.map(e => e.kind), ['introduces','uses','guides','verifies']);
assert.equal(edges.length, 16);
let valid = 0;
for (let mask = 0; mask < 2 ** edges.length; mask++) {
  const matches = paths.filter(p => (!p.u || !p.b) && (mask & p.mask) === p.mask);
  const expected = matches.length === 1 && !matches[0].u && !matches[0].b;
  const relations = edges.filter((_, i) => mask & (1 << i));
  let output;
  try {
    output = buildKnowledge({...teamPreset, objects: nodes, relations}, locations);
  } catch (error) {
    assert.match(String(error), /双入口/);
  }
  assert.equal(!!output, expected, '关系位图 ' + mask);
  if (output) {
    valid++;
    const path = matches[0];
    const ids = output.entries.log.links.map(link => link.id);
    assert.deepEqual(ids, [nodes[4].id, nodes[2 + path.s].id, nodes[8 + path.t].id, nodes[6 + path.p].id]);
    assert.equal(output.entries.recipe.links[0].id, nodes[0].id);
  }
}
assert(valid > 0 && valid < 65536);
console.log('双入口关系穷举 65536 组，有效', valid, '拒绝', 65536 - valid);

import {readdirSync, readFileSync} from 'node:fs';
import {resolve, relative, sep} from 'node:path';
import assert from 'node:assert/strict';

// Same rules on the actual working tree and a source snapshot. Neither Git
// tracking status nor a changed lockfile should distort the line count.
const ignored = new Set(['node_modules', '.git', '.docusaurus', '.vitepress', 'build', 'test-results', 'playwright-report']);
function* sources(path) {
  for (const ent of readdirSync(path, {withFileTypes:true})) {
    if (ignored.has(ent.name) || ent.isSymbolicLink()) continue;
    const child = resolve(path, ent.name);
    if (ent.isDirectory()) yield* sources(child);
    else if (/\.(?:[cm]?[jt]sx?|css|sql|py|lean|smt2)$/.test(ent.name)) yield child;
  }
}
function measure(root) {
  const stats = {production: {files:0,lines:0,bytes:0}, verification: {files:0,lines:0,bytes:0}, total: {files:0,lines:0,bytes:0}};
  for (const file of sources(root)) {
    const path = relative(root, file);
    const verification = /\.(?:test|spec)\./.test(path) || ['tests','proofs','bench'].includes(path.split(sep)[0]);
    const src = readFileSync(file, 'utf8');
    for (const item of [stats.total, verification ? stats.verification : stats.production]) {
      item.files++;
      item.lines += src.split('\n').length - Number(src.endsWith('\n'));
      item.bytes += Buffer.byteLength(src);
    }
  }
  assert(stats.production.files && stats.verification.files, 'empty source selection');
  return stats;
}
const baseline = process.env.GOODLOOP_BASELINE;
if (baseline) console.log('before', measure(resolve(baseline)));
console.log('current', measure(process.cwd()));

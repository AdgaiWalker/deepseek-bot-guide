#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {existsSync, readdirSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const docsDir = join(root, 'docs');
const i18nDir = join(root, 'i18n');
const locales = readdirSync(i18nDir, {withFileTypes: true})
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort();

function listDocs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, {encoding: 'utf8', recursive: true})
    .filter(file => /\.mdx?$/.test(file) && !file.startsWith('.'))
    .map(file => file.replaceAll('\\', '/'))
    .sort();
}

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const fromIdx = args.indexOf('--changed-from');
const changedFrom = fromIdx >= 0 ? args[fromIdx + 1] : '';

const sourceDocs = listDocs(docsDir);
const sourceSet = new Set(sourceDocs);
const missing = [];
const orphans = [];

for (const locale of locales) {
  const targetDir = join(i18nDir, locale, 'docusaurus-plugin-content-docs/current');
  const localeDocs = listDocs(targetDir);
  const localeSet = new Set(localeDocs);
  for (const rel of sourceDocs) {
    if (!localeSet.has(rel)) {
      missing.push({locale, doc: rel, path: relative(root, join(targetDir, rel)).replaceAll('\\', '/')});
    }
  }
  for (const rel of localeDocs) {
    if (!sourceSet.has(rel)) {
      orphans.push({locale, doc: rel, path: relative(root, join(targetDir, rel)).replaceAll('\\', '/')});
    }
  }
}

let changedSourceDocs = [];
if (changedFrom && !/^0+$/.test(changedFrom)) {
  try {
    const out = execFileSync('git', ['diff', '--name-only', `${changedFrom}..HEAD`, '--', 'docs/'], {
      cwd: root,
      encoding: 'utf8',
    });
    changedSourceDocs = out
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(s => /^docs\/.+\.mdx?$/.test(s));
  } catch {
    changedSourceDocs = [];
  }
}

const staleTargets = changedSourceDocs.flatMap(srcPath => {
  const rel = srcPath.replace(/^docs\//, '');
  return locales.map(locale => ({
    locale,
    source: srcPath,
    target: `i18n/${locale}/docusaurus-plugin-content-docs/current/${rel}`,
  }));
});

const report = {locales, sourceCount: sourceDocs.length, missing, orphans, changedSourceDocs, staleTargets};

if (asJson) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  console.log(`i18n sync check: ${sourceDocs.length} source docs × ${locales.length} locales (${locales.join(', ')})`);
  console.log(`  missing translations: ${missing.length}`);
  for (const item of missing) console.log(`    - ${item.path}`);
  console.log(`  orphan translations:  ${orphans.length}`);
  for (const item of orphans) console.log(`    - ${item.path}`);
  if (changedSourceDocs.length > 0) {
    console.log(`  changed source docs since ${changedFrom.slice(0, 7)}: ${changedSourceDocs.length}`);
    for (const src of changedSourceDocs) console.log(`    - ${src}`);
  }
}

import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {relative, resolve, dirname} from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const slash = (file: string) => file.replaceAll('\\', '/');
const files = ['src', 'plugins'].flatMap(dir => readdirSync(resolve(root, dir), {recursive: true, encoding: 'utf8'})
  .map(path => slash(dir + '/' + path)).filter(path => /\.tsx?$/.test(path) && !path.endsWith('.d.ts')));

test('模块边界 · 构建期不读取界面，浏览器不引用构建器，领域层保持纯净', () => {
  for (const dir of ['src/domain/', 'src/knowledge/', 'src/components/', 'src/pages/', 'src/theme/', 'plugins/'])
    assert(files.some(file => file.startsWith(dir)), '没有检查到模块 ' + dir);
  const edges = new Map<string,string[]>();
  for (const file of files) {
    const text = readFileSync(resolve(root, file), 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    const imports: string[] = [];
    function visit(node: ts.Node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier
        && ts.isStringLiteral(node.moduleSpecifier)) {
        const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly;
        if (!typeOnly) imports.push(node.moduleSpecifier.text);
      }
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
        && node.arguments.length && ts.isStringLiteral(node.arguments[0])) imports.push(node.arguments[0].text);
      ts.forEachChild(node, visit);
    }
    visit(source);
    const dependencies = imports.map(name => name.startsWith('.')
      ? slash(relative(root, resolve(root, dirname(file), name))) : name.replace(/^@site\//, ''));
    edges.set(file, dependencies.map(name => name.replace(/\.tsx?$/, '')));
    for (const name of dependencies) {
      if (file.startsWith('src/domain/')) assert.match(name, /^(src\/domain\/|valibot$)/, file + ' → ' + name);
      if (file.startsWith('plugins/')) assert.doesNotMatch(name, /^src\/(pages|components|theme)\//, file + ' → ' + name);
      if (file.startsWith('src/')) assert.doesNotMatch(name, /^(plugins|scripts|tests|bench|proofs)\/|^node:/, file + ' → ' + name);
      if (file.startsWith('src/knowledge/')) assert.doesNotMatch(name, /^src\/(pages|components|theme)\//, file + ' → ' + name);
    }
    if (file.startsWith('src/domain/')) assert.doesNotMatch(text, /\b(window|document|localStorage|sessionStorage|fetch)\s*[.(]/, file);
  }
  // Type-only imports are erased. Check the runtime graph, including lazy loads.
  const done = new Set<string>();
  function visit(name: string, ancestors: string[]) {
    if (done.has(name)) return;
    const file = [name + '.ts', name + '.tsx', name + '/index.ts', name + '/index.tsx'].find(f => edges.has(f));
    if (!file) return;
    assert(!ancestors.includes(file), [...ancestors, file].join(' → '));
    for (const next of edges.get(file)!) visit(next, [...ancestors, file]);
    done.add(name);
  }
  for (const file of files) visit(file.replace(/\.tsx?$/, ''), []);
  assert(done.size >= files.length);
});

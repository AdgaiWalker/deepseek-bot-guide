import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {cp, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import fc from 'fast-check';
import {chromium} from 'playwright';
import {channel} from './support/chromium.mjs';
import {clipboardMarkdown} from '../src/knowledge/public.ts';

// Only generated test copies are edited. Never point this test at a writer's
// open tab or source tree. Webpack must observe the changes on disk.
const root = await mkdtemp(join(tmpdir(), 'goodloop-writing-'));
let server, browser;
try {
  const files = ['content','docs','i18n','knowledge-sample','plugins','scripts','src','static',
    'docusaurus.config.ts','sidebars.ts','tsconfig.json','package.json'];
  await Promise.all(files.map(file => cp(file, join(root, file), {
    recursive: true, filter: path => !path.endsWith('.vitepress'),
  })));
  await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const {port} = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const baseURL = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [resolve('node_modules/@docusaurus/core/bin/docusaurus.mjs'),
    'start', '--no-open', '--host', '127.0.0.1', '--port', String(port)], {cwd: root, stdio: ['ignore','ignore','inherit']});
  const stop = () => server.kill();
  process.once('exit', stop);
  const deadline = Date.now() + 90_000;
  while (!(await fetch(baseURL, {method: 'HEAD', signal: AbortSignal.timeout(2000)}).catch(() => null))?.ok) {
    assert(server.exitCode === null && Date.now() < deadline, '开发服务器未就绪');
    await delay(150);
  }

  browser = await chromium.launch({channel});
  const page = await browser.newPage({baseURL, reducedMotion: 'reduce'});
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: {writeText: async text => {window.copy = text;}},
  }));
  await page.goto('/start/handbook');
  await page.waitForSelector('article h1');
  const query = page.getByRole('combobox');
  await page.keyboard.press('Control+k');
  await query.fill('知识库');
  await page.waitForSelector('[role=option] mark');
  await page.keyboard.press('Escape');

  const file = join(root, 'docs/handbook.mdx');
  const initial = await readFile(file, 'utf8');
  const edits = fc.sample(fc.uniqueArray(fc.stringMatching(/^[a-z]{18}$/), {minLength: 12, maxLength: 12}),
    {seed: 19621, numRuns: 1})[0];
  for (const word of edits) {
    await page.evaluate(word => {
      window.copy = null;
      const observer = new MutationObserver(() => {
        const article = document.querySelector('article');
        if (!article?.textContent.includes(word)) return;
        observer.disconnect();
        article.querySelector('button[class*=copyPage]').click();
      });
      observer.observe(document.body, {childList: true, characterData: true, subtree: true});
    }, word);
    await writeFile(file, `${initial}\n\n${word}\n`);
    await page.waitForFunction(() => window.copy !== null);
    const response = await page.request.get('/articles/start/handbook.md');
    const markdown = await response.text();
    assert(response.ok() && markdown.startsWith('# ') && markdown.includes(word));
    assert.equal(await page.evaluate(() => window.copy), clipboardMarkdown(markdown, baseURL), word);
    await page.keyboard.press('Control+k');
    await query.fill(word);
    const result = page.getByRole('option').filter({hasText: word});
    const href = await result.getAttribute('href');
    assert(href && href.startsWith('/start/handbook'), `unexpected href: ${href}`);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors, []);
  console.log(edits.length, '次连续保存，正文、复制、Markdown 和搜索一致');
  process.off('exit', stop);
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.kill()) await once(server, 'exit');
  await rm(root, {recursive: true, force: true});
}

import {expect, test} from 'playwright/test';
import fc from 'fast-check';
import {skyForHour} from '../../src/domain/landscape';

test('自动时段、手选时段与阅读主题具备独立的优先级', async ({page}) => {
  const date = (h: number) => new Date(2026, 11, 13, h);
  await page.clock.setFixedTime(date(12));
  await page.goto('/');
  const scene = page.locator('#world[data-ready=true]');
  await scene.waitFor();
  const toggle = page.locator('[data-appearance]').first();
  await fc.assert(fc.asyncProperty(fc.integer({min: 0, max: 23}), fc.integer({min: 0, max: 4}),
    async (hour, manual) => {
      await page.locator(`[data-time="${manual}"]`).click();
      await page.clock.setFixedTime(date(hour));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await toggle.click();
      const reading = await page.locator('html').getAttribute('data-theme');
      await expect(scene).toHaveAttribute('data-sky', String(manual));
      await page.locator('[data-time="auto"]').click();
      await expect(scene).toHaveAttribute('data-sky', String(skyForHour(hour)));
      await expect(page.locator('html')).toHaveAttribute('data-theme', reading!);
    }), {numRuns: 16, seed: 1384, examples: [[0,1],[5,2],[8,3],[16,4],[19,0],[23,1]]});
});

test('第三颗星的旧回调让位于用户，连点 Loop 不重叠或自动开启环境音', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      document.documentElement.dataset.calls = String(Number(document.documentElement.dataset.calls || 0) + 1);
      return play.call(this);
    };
  });
  await page.goto('/');
  await page.waitForSelector('#world[data-ready=true]');
  await expect(page.locator('#world')).toHaveAttribute('data-sky', '0');
  await page.locator('button[class*=robot]').dblclick();
  await expect(page.locator('html')).toHaveAttribute('data-calls', '1');
  await expect(page.locator('button[class*=mill]')).toHaveAttribute('aria-pressed', 'false');
  for (const x of [86, 130, 180]) await page.locator('button[class*=field]').click({position: {x, y: 110}});
  await page.locator('[data-time="1"]').click();
  await page.waitForTimeout(1050);
  await expect(page.locator('#world')).toHaveAttribute('data-sky', '1');
  await page.locator('#explore').click();
  await page.waitForSelector('article h1');
  await page.locator('.navbar__brand').first().click();
  await page.waitForSelector('#world[data-ready=true]');
  await expect(page.locator('#world')).toHaveAttribute('data-sky', '1');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('goodloop.v1.garden')!).length)).toBe(3);
});

test('脚本、WebGL、存储或音频任一缺失时仍可从路牌读取首课原文', async ({browser,baseURL}) => {
  for (const failure of ['js', 'gl', 'storage', 'voice']) {
    const page = await browser.newPage({baseURL, javaScriptEnabled: failure !== 'js', viewport: {width: 390,height: 844}});
    try {
      if (failure !== 'js') await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
      if (failure === 'gl') await page.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {value: () => null}));
      if (failure === 'storage') await page.addInitScript(() => {
        for (const name of ['localStorage','sessionStorage'])
          Object.defineProperty(window, name, {get() {throw new DOMException('Blocked', 'SecurityError');}});
      });
      if (failure === 'voice') await page.route('**/audio/**', route => route.abort());
      await page.goto('/');
      if (failure === 'gl') await page.waitForSelector('#world[data-plain=true]');
      if (failure === 'voice') {
        await page.locator('button[class*=robot]').click();
        await expect(page.locator('#world [aria-live=polite]')).toContainText('Loop');
      }
      await page.locator('#explore').click();
      if (failure === 'js') {
        await expect(page.locator('#first-assignment-copy')).toHaveCount(1);
        await expect(page.locator('#first-assignment-copy')).toBeHidden();
        await expect(page.locator('button[class*=copyPage]')).toHaveCount(1);
        await expect(page.locator('button[class*=copyPage]')).toBeHidden();
      }
      const original = page.locator('article details:has(textarea)').filter({has:page.locator('a[href*=first-assignment]')});
      await original.locator('summary').click();
      expect((await original.locator('textarea').inputValue()).length).toBeGreaterThan(500);
      if (failure === 'storage') {
        await page.locator('article input[type=checkbox]').first().check();
        await expect(page.locator('article [role=status]').filter({hasText:'无法保存'})).toHaveCount(1);
      }
    } finally {await page.close();}
  }
});

test('恢复 WebGL 上下文时路牌不中断，恢复后点击仍然直达首课', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.goto('/');
  await page.waitForSelector('#world[data-ready=true]');
  const extension = await page.evaluateHandle(() =>
    document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!);
  await extension.evaluate(ext => ext.loseContext());
  await page.waitForSelector('#world[data-plain=true]');
  await expect(page.locator('#explore')).toBeVisible();
  await extension.evaluate(ext => ext.restoreContext());
  await page.waitForSelector('#world[data-ready=true]');
  await page.locator('#explore').click();
  await page.waitForURL('**/start/first-task');
});

test('更新失败与未变更分开，撤销关注后晚到的响应不能复活订阅', async ({page}) => {
  const key = 'goodloop.v1.watch';
  let mode = 'real', calls = 0;
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => {resume = resolve;});
  await page.route('**/knowledge/updates.json', async route => {
    calls++;
    expect(route.request().headers().referer).toBeUndefined();
    if (mode === 'offline') return route.abort();
    if (mode === 'unknown') return route.fulfill({json:{}});
    if (mode === 'held') await waiting;
    await route.continue();
  });
  await page.goto('/start/review-bot');
  await page.waitForSelector('html[data-has-hydrated=true]');
  expect(calls).toBe(0);
  await page.getByText('留意更新', {exact:true}).click();
  await expect(page.getByText('与关注时的版本一致')).toBeVisible();
  const checked = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).checked, key);
  const last = await checked();
  expect(last).toBeGreaterThan(0);
  mode = 'offline';
  await page.reload();
  await expect(page.getByText('暂时无法检查更新', {exact:false})).toBeVisible();
  mode = 'unknown';
  await page.getByText('重试',{exact:true}).click();
  await expect(page.getByText('证据不足，待核对',{exact:false})).toBeVisible();
  expect(await checked()).toBe(last);
  mode = 'held';
  const pending = page.waitForRequest('**/knowledge/updates.json');
  const settled = new Promise<void>(resolve => {
    const done = (item: {url(): string}) => {
      if (!item.url().includes('/knowledge/updates.json')) return;
      page.off('requestfailed', done);
      page.off('response', done);
      resolve();
    };
    page.on('requestfailed', done);
    page.on('response', done);
  });
  await page.getByText('重试',{exact:true}).click();
  await pending;
  await page.getByText('取消关注',{exact:true}).click();
  resume();
  await settled;
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
  await expect(page.getByText('留意更新',{exact:true})).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBeNull();
  await page.reload();
  await page.waitForSelector('html[data-has-hydrated=true]');
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBeNull();
});

test('未核验的缓存不能短暂显示信封，核验后仅提示一次', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.addInitScript(() => {
    if (!localStorage.getItem('goodloop.v1.watch'))
      localStorage.setItem('goodloop.v1.watch', JSON.stringify({baseline: 'v0.4.6', status: 'changed'}));
    new MutationObserver(changes => {
      for (const change of changes) for (const node of Array.from(change.addedNodes)) {
        if (node instanceof Element && node.matches('#world > button[aria-haspopup=dialog]'))
          document.documentElement.dataset.showedLetter = 'yes';
      }
    }).observe(document, {childList:true, subtree:true});
  });
  let allow!: () => void;
  const paused = new Promise<void>(resolve => {allow = resolve;});
  await page.route('**/knowledge/updates.json', async route => {await paused; await route.continue();});
  const checking = page.waitForRequest('**/knowledge/updates.json');
  await page.goto('/', {waitUntil:'domcontentloaded'});
  await checking;
  await page.waitForSelector('#world[data-ready=true]');
  const letter = page.locator('#world > button[aria-haspopup=dialog]');
  await expect(letter).toHaveCount(0);
  expect(await page.locator('html').getAttribute('data-showed-letter')).toBeNull();
  allow();
  await letter.click();
  await page.getByText('忽略这次', {exact:true}).click();
  const verified = page.waitForResponse('**/knowledge/updates.json');
  await page.reload();
  await verified;
  await page.waitForSelector('#world[data-ready=true]');
  await expect(letter).toHaveCount(0);
  expect(await page.locator('html').getAttribute('data-showed-letter')).toBeNull();
});

test('首屏加载不依赖语音，按住请求时主页和关于页仍能完成加载', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  let finish!: () => void;
  const held = new Promise<void>(resolve => {finish = resolve;});
  await page.route('**/audio/**', async route => {await held; await route.abort();});
  try {
    for (const path of ['/', '/about']) {
      const request = page.waitForRequest('**/audio/**');
      await page.goto(path, {waitUntil: 'load', timeout: 10000});
      await request;
      expect(await page.evaluate(() => document.readyState)).toBe('complete');
      await expect(page.locator(path === '/' ? '#explore' : 'figure a[download]')).toBeVisible();
    }
  } finally {finish();}
});

test('离线又存不进去时，失败状态不能退回到上次缓存的成功，仍可重试', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('goodloop.v1.watch', JSON.stringify({baseline:'v0.4.7', status:'same', checked: 12345}));
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'goodloop.v1.watch') throw Error('storage failure');
      write.call(this, key, value);
    };
  });
  const url = '**/knowledge/updates.json';
  await page.route(url, route => route.abort());
  await page.goto('/start/review-bot');
  await expect(page.getByText('浏览器未能保存更改。')).toBeVisible();
  await expect(page.getByText('暂时无法检查更新', {exact:false})).toBeVisible();
  await expect(page.getByText('与关注时的版本一致')).toHaveCount(0);
  await page.unroute(url);
  await page.getByText('重试', {exact:true}).click();
  await expect(page.getByText('与关注时的版本一致')).toBeVisible();
  await expect(page.getByText('浏览器未能保存更改。')).toBeVisible();
});

test('减少动态模式下点击 Loop 挥手结束后阴影恢复原状，不冻结抬手投影', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.setViewportSize({width: 1280, height: 800});
  await page.route('**/audio/**', route => route.abort());
  await page.goto('/');
  await page.waitForSelector('#world[data-ready=true]');
  await expect(page.locator('#world')).toHaveAttribute('data-sky', '0');
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
  await page.mouse.move(1, 1);
  await settle();
  const canvas = page.locator('#world canvas');
  const shadowClip = {x: 680, y: 480, width: 260, height: 210};
  const beforeFull = await canvas.screenshot();
  const beforeShadow = await page.screenshot({clip: shadowClip});
  await page.locator('button[class*=robot]').click();
  await page.mouse.move(1, 1);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await settle();
  const duringShadow = await page.screenshot({clip: shadowClip});
  expect(duringShadow.equals(beforeShadow)).toBe(false);
  // Wait past waveUntil (1350ms) and dialogue dismissal (1450ms) so the post-wave frame renders
  await expect(page.locator('#world [aria-live=polite] > *')).toHaveCount(0, {timeout: 5000});
  await page.waitForTimeout(250);
  await settle();
  const afterFull = await canvas.screenshot();
  expect(afterFull.equals(beforeFull)).toBe(true);
});

test('主页更新信封遇到存储写删失败时显示错误提示且可正常关闭不死锁', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.addInitScript(() => {
    if (!localStorage.getItem('goodloop.v1.watch'))
      localStorage.setItem('goodloop.v1.watch', JSON.stringify({baseline: 'v0.4.6'}));
  });
  await page.goto('/');
  await page.waitForSelector('#world[data-ready=true]');
  const letter = page.locator('#world > button[aria-haspopup=dialog]');
  await expect(letter).toBeVisible();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    const remove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'goodloop.v1.watch') throw Error('storage failure');
      return write.call(this, key, value);
    };
    Storage.prototype.removeItem = function (key) {
      if (key === 'goodloop.v1.watch') throw Error('storage failure');
      return remove.call(this, key);
    };
  });
  // Case 1: 忽略这次 (setItem fails) -> shows error notice and closes via 关闭 without deadlocking
  await letter.click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toHaveCount(1);
  await dialog.getByText('忽略这次', {exact: true}).click();
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByText('浏览器未能保存更改。')).toBeVisible();
  await dialog.getByRole('button', {name: '关闭'}).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // Case 2: 取消关注 (removeItem fails) -> shows error notice and closes via Escape without deadlocking
  await letter.click();
  await expect(dialog).toHaveCount(1);
  await dialog.getByText('取消关注', {exact: true}).click();
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByText('浏览器未能保存更改。')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

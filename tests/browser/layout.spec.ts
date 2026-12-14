import {expect, test} from 'playwright/test';
import fc from 'fast-check';
import {languages} from '../../src/domain/languages';
import {buildSidebarsFromTree, goodloopTree} from '../../src/goodloop-tree';
import {readFileSync} from 'node:fs';

const pathFor = (locale: string) => locale === 'zh-Hans' ? '' : '/' + locale;
const samples = [320, 390, 996, 997, 1024, 1091, 1151, 1366, 1441, 1664];
const dimensions = fc.record({
  width: fc.integer({min: 320, max: 1980}),
  height: fc.integer({min: 320, max: 1200}),
});

test('七语种顶栏、文章与落日标语不相撞，二维码及下载指向同一份文件', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  const original = readFileSync('static/img/diybot-wechat.png');
  expect(languages).toHaveLength(7);
  for (const locale of languages) {
    const prefix = pathFor(locale);
    await page.goto(prefix + '/start/first-task');
    await page.waitForSelector('html[data-has-hydrated=true]');
    await expect(page.locator('article h1')).toHaveCount(1);
    await expect(page.locator('article input[type=checkbox]')).toHaveCount(4);
    await expect(page.locator('article a[href$="/start/install"]').first()).toBeVisible();
    const correctlyPlaced = await page.evaluate(() => {
      const link = document.querySelector('article a[href$="/start/install"]')!;
      return !!(link.compareDocumentPosition(document.querySelector('#first-assignment-copy')!) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(correctlyPlaced).toBe(true);
    await fc.assert(fc.asyncProperty(fc.integer({min: 320, max: 1880}), async width => {
      await page.setViewportSize({width, height: 820});
      const errors = await page.evaluate(() => {
        const rect = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        const title = rect('.navbar__brand'), search = rect('.navbar button[aria-keyshortcuts]');
        const guide = rect('.guide-menu__trigger');
        return [document.documentElement.scrollWidth <= innerWidth, title.right <= search.left + 0.5,
          guide.width === 0 || guide.left >= search.right];
      });
      expect(errors).toEqual([true, true, true]);
    }), {seed: 4138, numRuns: samples.length + 8, examples: samples.map(w => [w])});
    await page.setViewportSize({width: 1280, height: 800});
    await page.locator(`.navbar__items--right .navbar__link[href="${prefix}/about"]`).click();
    await expect(page.locator('figure img')).toHaveCount(1);
    await expect(page.locator('figure')).toContainText('DIYBOT');
    const src = await page.locator('figure img').getAttribute('src');
    expect(src).toBe(prefix + '/img/diybot-wechat.png');
    await expect(page.locator('figure a[download]')).toHaveAttribute('href', src!);
    expect((await (await page.request.get(src!)).body()).equals(original)).toBe(true);
    await page.goto(prefix + '/');
    await page.waitForSelector('#world[data-ready=true]');
    await page.locator('[data-time="1"]').click();
    for (const [width, height] of [[997,768], [880,600], [730,768], [320,320], [320,375], [390,844], [1280,800]]) {
      await page.setViewportSize({width, height});
      const clear = await page.evaluate(async () => {
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        const text = document.querySelector('#world > p')!.getBoundingClientRect();
        const sun = document.querySelector('button[class*=orb]')!.getBoundingClientRect();
        return sun.right <= text.left || sun.top >= text.bottom;
      });
      expect(clear, `${locale} ${width}×${height} 落日遮挡标语`).toBe(true);
    }
  }
});

test('路牌、Loop、继续阅读和时间按钮始终能在各自的中心点被命中', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.addInitScript(() => sessionStorage.setItem('goodloop.v1.reading',
    JSON.stringify({doc: 'first-task', anchor: 'tools', fraction: 0})));
  await page.goto('/');
  await page.waitForSelector('#world[data-ready=true]');
  await page.waitForSelector('#resume');
  const fixed = [[320,320], [360,412], [412,460], [1024,910], [320,568], [390,844], [480,320], [568,320], [844,390], [768,1024], [1440,900]];
  await fc.assert(fc.asyncProperty(dimensions, fc.integer({min: 0, max: 4}), async (viewport, sky) => {
    await page.setViewportSize(viewport);
    await page.locator(`button[data-time="${sky}"]`).evaluate((b: HTMLButtonElement) => b.click());
    await expect(page.locator('#world')).toHaveAttribute('data-sky', String(sky));
    const checks = await page.evaluate(async () => {
      for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame);
      const controls = Array.from(document.querySelectorAll('#explore, #resume, #world > button:not([class*=field]), #world footer button'));
      return controls.map(el => {
        const {left, top, width, height} = el.getBoundingClientRect();
        const hit = document.elementFromPoint(left + width/2, top + height/2);
        return width >= 36 && height >= 36 && el.contains(hit)
          ? true : [el.id || el.getAttribute('aria-label'), hit?.closest('a,button')?.className];
      });
    });
    expect(checks).toHaveLength(14);
    expect(checks.filter(check => check !== true)).toEqual([]);
  }), {numRuns: fixed.length * 2 + 25, seed: 7140, examples: fixed.flatMap(([width,height]) =>
    [1,4].map(sky => [{width,height}, sky] as [{width:number; height:number}, number]))});
});

test('文档进场、菜单宽限、键盘焦点以及重新展开的侧栏', async ({page}) => {
  await page.goto('/start/install');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const menu = page.locator('.guide-menu').first(), trigger = menu.locator('summary');
  await trigger.hover();
  await expect(menu).toHaveJSProperty('open', true);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(65);
  await expect(menu).toHaveJSProperty('open', true);
  await trigger.hover();
  await expect(menu.locator('.handbook-entry.dropdown__link--active')).toHaveAttribute('href', '/start/first-task');
  await trigger.focus();
  await trigger.dispatchEvent('focusout', {relatedTarget: null});
  await expect(menu).toHaveJSProperty('open', true);
  await page.locator('.navbar__brand').first().focus();
  await expect(menu).toHaveJSProperty('open', false);
  await trigger.focus();
  await trigger.press('ArrowDown');
  await expect(menu.locator('a').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveJSProperty('open', false);
  await expect(trigger).toBeFocused();
  const expectedGuideCount = buildSidebarsFromTree(goodloopTree).guide.reduce((n, g) => n + g.items.length, 0);
  const links = page.locator('.theme-doc-sidebar-item-link .menu__link');
  await expect(links).toHaveCount(expectedGuideCount);
  const labels = await links.allTextContents();
  expect(labels.map(text => parseInt(text))).toEqual(Array.from({length: expectedGuideCount}, (_, i) => i + 1));
  await page.locator('.theme-doc-sidebar-menu .menu__link--sublist').first().click();
  await trigger.click();
  await menu.locator('.handbook-entry').nth(1).click();
  await expect(page.locator('#first-assignment-copy')).toBeInViewport();
  await expect(links.first()).toBeVisible();
});

test('各语言所有公开页面在四个断点都能阅读，整页复制逐字对照构建原文', async ({page}) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {if (response.status() >= 400) errors.push(response.url());});
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {value: {
    writeText: async (text: string) => {document.documentElement.dataset.copied = text;},
  }}));
  for (const lang of languages) {
    const {knowledge, copy} = JSON.parse(readFileSync(`.docusaurus/verify/${lang}.json`, 'utf8'));
    const docs = Object.keys(copy);
    expect(docs.length).toBeGreaterThan(0);
    for (const route of [knowledge.baseUrl, knowledge.baseUrl + 'about', ...docs]) {
      await page.goto(route, {waitUntil: 'domcontentloaded'});
      await page.waitForSelector('html[data-has-hydrated=true]');
      if (route === knowledge.baseUrl) await page.waitForSelector('#world[data-ready=true]');
      if (Object.hasOwn(copy, route)) {
        const origin = new URL(page.url()).origin;
        const expected = copy[route].replace(/(\]\(<?)\/(?!\/)/g, '$1' + origin + '/');
        await page.locator('article button[class*=copyPage]').click();
        expect(await page.locator('html').getAttribute('data-copied'), route).toBe(expected);
      }
      for (const width of [320, 390, 997, 1366]) {
        await page.setViewportSize({width, height: 820});
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
        expect(fits, `${route} @ ${width}`).toBe(true);
      }
    }
  }
  expect(errors).toEqual([]);
});

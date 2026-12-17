import {test, expect, type Page} from 'playwright/test';
import fc from 'fast-check';
import {languages, localeConfigs} from '../../src/domain/languages';

const docRoute = '/start/handbook';
const copyBtnSelector = 'button[class*=copyPage]';
const copyStates: [boolean, boolean, boolean, boolean][] = Array.from({length: 16}, (_, n) =>
  [!!(n & 1), !!(n & 2), !!(n & 4), !!(n & 8)]);
type Copy = {text: string; yes: () => void; no: () => void};
declare global {interface Window {copies: Copy[]}}

async function intercept(page: Page) {
  await page.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: (text: string) => new Promise<void>((yes, no) => window.copies.push({text, yes, no})),
    }});
  });
  await page.goto(docRoute);
  await page.waitForSelector('html[data-has-hydrated=true]');
}

test('复制的旧响应不覆盖新结果，原文回退只在焦点未移动时选中', async ({page}) => {
  await intercept(page);
  const button = page.locator(copyBtnSelector);
  const field = button.locator('xpath=ancestor::div[descendant::textarea][1]').locator('textarea').first();
  await fc.assert(fc.asyncProperty(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(),
    async (older, success, reverse, blur) => {
      await page.reload();
      await page.waitForSelector('html[data-has-hydrated=true]');
      const position = () => page.locator('article h2').first().evaluate((e: HTMLElement) => e.offsetTop);
      const before = await position();
      await button.click();
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await button.click();
      if (blur) await page.locator('.navbar__brand').first().focus();
      const finish = (i: number, ok: boolean) => page.evaluate(([n, yes]) => {
        const copy = window.copies[Number(n)];
        if (yes) copy.yes(); else copy.no();
      }, [i, ok]);
      if (!reverse) await finish(0, older);
      await finish(1, success);
      if (reverse) await finish(0, older);
      await expect(button).toHaveAttribute('data-status', success ? 'copied' : blur ? 'manual' : 'select');
      if (blur) await expect(page.locator('.navbar__brand').first()).toBeFocused();
      if (success) {
        expect(await position()).toBe(before);
      } else if (!blur) {
        await expect(field).toBeFocused();
        const selection = await field.evaluate((el: HTMLTextAreaElement) =>
          el.value.slice(el.selectionStart, el.selectionEnd));
        expect(selection.length).toBeGreaterThan(50);
        expect(selection).toBe(await page.evaluate(() => window.copies[1].text));
      }
    }), {seed: 201244, numRuns: copyStates.length, examples: copyStates});
});

test('超时、离开页面或再次复制后，迟到的回调不能再写状态', async ({page}) => {
  await intercept(page);
  const button = page.locator(copyBtnSelector);
  await button.click();
  await expect(button).toHaveAttribute('data-status', 'select', {timeout: 5000});
  await page.evaluate(() => window.copies[0].yes());
  await expect(button).toHaveAttribute('data-status', 'select');
  await button.click();
  await page.locator('.navbar__link[href="/start/tools"]').first().click();
  await page.waitForURL('**/start/tools');
  await page.evaluate(() => window.copies[1].no());
  await expect(page.locator('textarea:visible')).toHaveCount(0);
});

test('文档与查询参数跨语言保持，搜索词只属于原语言', async ({page}) => {
  await intercept(page);
  const langs = [...languages.slice(1), languages[0]].map(code => 'htmlLang' in localeConfigs[code]
    ? localeConfigs[code].htmlLang : code);
  expect(langs).toHaveLength(7);
  await page.goto(docRoute + '?from=property');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const query = page.getByRole('combobox');
  await page.keyboard.press('Control+k');
  await query.fill('知识库');
  await expect(page.locator('[role=option] mark').first()).toHaveText('知识库');
  await query.dispatchEvent('compositionend');
  await page.keyboard.press('Enter');
  await expect(query).toBeVisible();
  await page.keyboard.press('Escape');
  for (const lang of langs) {
    const menu = page.locator('details:has(a[lang="en"])');
    await menu.locator('summary').click();
    await menu.locator(`a[lang="${lang}"]`).click();
    await page.waitForSelector(`html[lang="${lang}"][data-has-hydrated=true]`);
    expect(page.url()).toContain(docRoute + '?from=property');
    await page.keyboard.press('Control+k');
    await expect(query).toHaveValue(lang === 'zh-CN' ? '知识库' : '');
    await page.keyboard.press('Escape');
    await page.locator(copyBtnSelector).click();
    await page.evaluate(() => window.copies[0].yes());
    await expect(page.locator(copyBtnSelector)).toHaveAttribute('data-status', 'copied');
  }
});

test('当前部署的七语种复制与公开 Markdown 相符，搜到的出处属于当前语言', async ({page}) => {
  await intercept(page);
  for (const locale of languages) {
    const prefix = locale === 'zh-Hans' ? '' : '/' + locale;
    await page.goto(prefix + docRoute);
    await page.waitForSelector('html[data-has-hydrated=true]');
    const response = await page.request.get(prefix + '/articles/start/handbook.md');
    expect(response.status()).toBe(200);
    const raw = await response.text();
    expect(raw.length).toBeGreaterThan(50);
    const expected = raw.replace(/\]\(\/(?!\/)/g, '](' + new URL(page.url()).origin + '/');
    const button = page.locator(copyBtnSelector);
    await button.click();
    const content = await page.evaluate(() => {
      const request = window.copies[0];
      request.yes();
      return request.text;
    });
    expect(content).toBe(expected);
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('Bot');
    await page.waitForSelector('[role=option] mark');
    const results = await page.getByRole('option').evaluateAll(links => links.map(link => link.getAttribute('href')));
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(url => url?.startsWith(prefix + '/'))).toBe(true);
    await page.keyboard.press('Escape');
  }
});

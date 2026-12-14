import {test, expect} from 'playwright/test';
import {readFileSync} from 'node:fs';
import fc from 'fast-check';

test('任意勾选组合、刷新和导出再导入恢复同一清单，清除后不会被延时保存写回', async ({page}) => {
  await page.goto('/start/first-task');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const preferences = page.getByRole('button', {name: '偏好与本地记录'});
  const inspect = page.getByText('查看本地记录', {exact: true});
  const clear = page.getByRole('button',{name:'全部清除'});
  const checks = page.locator('article input[type=checkbox]');
  await expect(checks).toHaveCount(4);
  await fc.assert(fc.asyncProperty(fc.uniqueArray(fc.integer({min: 0,max: 3}), {minLength: 1}),
    async selected => {
      for (let i = 0; i < 4; i++) await checks.nth(i).setChecked(selected.includes(i));
      await page.reload();
      await page.waitForSelector('html[data-has-hydrated=true]');
      for (let i = 0; i < 4; i++) await expect(checks.nth(i)).toBeChecked({checked: selected.includes(i)});
    }), {seed: 3014, numRuns: 6});
  await preferences.click();
  await page.getByText('下次保留阅读和清单进度').click();
  await inspect.click();
  const event = page.waitForEvent('download');
  await page.getByText('导出 JSON').click();
  const file = await (await event).path();
  const {records} = JSON.parse(readFileSync(file!, 'utf8'));
  expect(records.checks.selected.length).toBeGreaterThan(0);
  expect(Object.keys(records).every(key => !key.startsWith('query.') && key !== 'sky')).toBe(true);
  await clear.click();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await expect(page.locator('article input:checked')).toHaveCount(records.checks.selected.length);
  await inspect.click();
  await clear.click();
  await page.getByRole('button',{name:'确认清除'}).click();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForSelector('html[data-has-hydrated=true]');
  await expect(page.locator('article input:checked')).toHaveCount(0);
  await preferences.click();
  await inspect.click();
  await page.locator('dialog[open] input[type=file]').setInputFiles(file!);
  await page.getByRole('button',{name:'确认导入'}).click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 4; i++) await expect(checks.nth(i)).toBeChecked({checked: records.checks.selected.includes(i)});
});

test('继续阅读只对这次导航生效，显式链接始终优先', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.goto('/start/first-task');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const review = page.locator('#review');
  await review.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top + 160));
  const before = await review.evaluate(el => el.getBoundingClientRect().top);
  await page.locator('.navbar__brand').first().click();
  await page.locator('#resume').click();
  await expect.poll(async () => Math.abs((await review.evaluate(el => el.getBoundingClientRect().top)) - before)).toBeLessThan(12);
  await page.goto('/start/first-task#assign');
  await expect(page.locator('#assign')).toBeInViewport();
  await expect(page.locator('#first-assignment-copy')).toBeInViewport();
});

test('搜索索引失败可重试，查询文字和关闭后的焦点不丢失', async ({page}) => {
  let block = false, failures = 0;
  await page.route('**/assets/js/**', route => {
    if (!block) return route.continue();
    failures++;
    return route.abort();
  });
  await page.goto('/start/first-task');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const trigger = page.locator('[aria-keyshortcuts]').first();
  block = true;
  await trigger.click();
  const input = page.getByRole('combobox');
  await input.fill('子目录');
  await expect(page.getByText('重试', {exact:true})).toBeVisible();
  expect(failures).toBeGreaterThan(0);
  block = false;
  await page.getByText('重试', {exact:true}).click();
  await expect(page.locator('[role=option]')).toHaveCount(4);
  await expect(input).toHaveValue('子目录');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('搜索超时后迟到的索引只能服务当前查询，键盘移动不能改变排序和高亮', async ({page}) => {
  await page.goto('/start/first-task');
  await page.waitForSelector('html[data-has-hydrated=true]');
  let release!: () => void;
  const gate = new Promise<void>(resolve => {release = resolve;});
  let requests = 0;
  await page.route('**/assets/js/**', async route => {
    requests++;
    await gate;
    await route.continue();
  });
  await page.clock.install();
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox');
  await input.fill('微信');
  await expect.poll(() => requests).toBeGreaterThan(0);
  await page.clock.fastForward(6100);
  const retry = page.getByText('重试', {exact: true});
  await expect(retry).toBeVisible();
  await input.fill('子目录');
  await retry.click();
  release();
  const rows = page.getByRole('option');
  await expect(rows).toHaveCount(4);
  await expect(input).toHaveValue('子目录');
  const original = await rows.allTextContents();
  const hits = await rows.locator('mark').allTextContents();
  expect(hits.length).toBeGreaterThan(0);
  expect(hits.every(s => s === '子目录')).toBe(true);
  for (const [key, n] of [['ArrowUp', 3], ['ArrowDown', 0], ['ArrowDown', 1]] as const) {
    await input.press(key);
    await expect(rows.nth(n)).toHaveAttribute('aria-selected', 'true');
    expect(await rows.allTextContents()).toEqual(original);
    expect(await rows.locator('mark').allTextContents()).toEqual(hits);
  }
  await expect(retry).toHaveCount(0);
});

test('导出遇到读取故障先告知用户，恢复访问后可重新下载完整记录', async ({page}) => {
  await page.goto('/start/first-task');
  await page.waitForSelector('html[data-has-hydrated=true]');
  await page.locator('article input[type=checkbox]').first().check();
  await page.getByRole('button', {name: '偏好与本地记录'}).click();
  await page.getByText('查看本地记录', {exact: true}).click();
  await page.evaluate(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === 'goodloop.v1.checks') throw Error('storage failure');
      return read.call(this, key);
    };
    document.addEventListener('restore', () => {Storage.prototype.getItem = read;}, {once: true});
  });
  let downloads = 0;
  page.on('download', () => downloads++);
  const button = page.getByText('导出 JSON', {exact: true});
  await button.click();
  await expect(page.getByText('无法完整读取本地记录，未导出文件。')).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('restore')));
  const ok = page.waitForEvent('download');
  await button.click();
  const file = await (await ok).path();
  expect(JSON.parse(readFileSync(file!, 'utf8')).records.checks.selected).toEqual([0]);
  expect(downloads).toBe(1);
});

test('离线点击偏好与本地记录不崩溃，且偏好与搜索对话框不能同时叠层打开', async ({page, context}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const searchDialog = page.getByRole('dialog', {name: '搜索全站内容'});
  const searchInput = page.getByRole('combobox', {name: '搜索全站内容'});
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.goto('/');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const searchTrigger = page.locator('.navbar button[aria-keyshortcuts]').first();
  await page.keyboard.press('Control+k');
  await expect(searchDialog).toHaveCount(1);
  await searchDialog.getByRole('button', {name: '偏好与本地记录'}).click();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(searchDialog).toHaveCount(0);
  await expect(page.getByRole('heading', {name: '偏好与本地记录'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(searchTrigger).toBeFocused();
  await page.goto('/start/first-task');
  await page.waitForSelector('html[data-has-hydrated=true]');
  await page.route('**/*.js', route => route.abort());
  await context.setOffline(true);
  try {
    const footerPreferences = page.locator('.footer__preferences');
    await footerPreferences.click();
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(page.getByRole('heading', {name: '偏好与本地记录'})).toBeVisible();
    // Search shortcut must not stack a second modal over Preferences
    await page.keyboard.press('Control+k');
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(searchDialog).toHaveCount(0);
    await expect(searchInput).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(footerPreferences).toBeFocused();
    // Opening Preferences while Search is open must not stack two modals either
    await page.keyboard.press('Control+k');
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(searchDialog).toHaveCount(1);
    await expect(searchInput).toBeVisible();
    await footerPreferences.evaluate((el: HTMLButtonElement) => el.click());
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(page.getByRole('heading', {name: '偏好与本地记录'})).toHaveCount(0);
    await searchDialog.getByRole('button', {name: '偏好与本地记录'}).click();
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(searchDialog).toHaveCount(0);
    await expect(page.getByRole('heading', {name: '偏好与本地记录'})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
  expect(errors).toEqual([]);
});

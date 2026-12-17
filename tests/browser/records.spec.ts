import {test, expect} from 'playwright/test';
import {readFileSync} from 'node:fs';

test('本地阅读记录导出、取消清除、确认清除与重新导入恢复一致', async ({page}) => {
  await page.goto('/start/handbook');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const preferences = page.getByRole('button', {name: '偏好与本地记录'});
  const inspect = page.getByText('查看本地记录', {exact: true});
  const clear = page.getByRole('button', {name: '全部清除'});

  await preferences.click();
  await page.getByText('下次保留阅读和清单进度').click();
  await inspect.click();
  const event = page.waitForEvent('download');
  await page.getByText('导出 JSON').click();
  const file = await (await event).path();
  const {records} = JSON.parse(readFileSync(file!, 'utf8'));
  expect(records.reading?.doc).toBe('handbook');
  expect(Object.keys(records).every(key => !key.startsWith('query.') && key !== 'sky')).toBe(true);

  await clear.click();
  await page.getByRole('button', {name: '取消', exact: true}).click();
  expect(await page.evaluate(() => localStorage.getItem('goodloop.v1.reading'))).not.toBeNull();

  await inspect.click();
  await clear.click();
  await page.getByRole('button', {name: '确认清除'}).click();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => localStorage.getItem('goodloop.v1.reading'))).toBeNull();

  await preferences.click();
  await inspect.click();
  await page.locator('dialog[open] input[type=file]').setInputFiles(file!);
  await page.getByRole('button', {name: '确认导入'}).click();
  await page.keyboard.press('Escape');
  // Clearing all also turns off persistent progress; with remember off the
  // imported progress belongs to this tab's session storage.
  const restored = await page.evaluate(() => JSON.parse(sessionStorage.getItem('goodloop.v1.reading') || 'null'));
  expect(restored?.doc).toBe('handbook');
});

test('继续阅读只对这次导航生效，显式链接始终优先', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 12));
  await page.goto('/start/handbook');
  await page.waitForSelector('html[data-has-hydrated=true]');
  await page.locator('.navbar__brand').first().click();
  await page.waitForSelector('#resume');
  await page.locator('#resume').click();
  await page.waitForURL('**/start/handbook*');
  await expect(page.locator('article h1')).toBeVisible();
  await page.goto('/start/handbook#goodloop-站是什么');
  await expect(page.locator('article h2').last()).toBeInViewport();
});

test('搜索索引失败可重试，查询文字和关闭后的焦点不丢失', async ({page}) => {
  let block = false, failures = 0;
  await page.route('**/assets/js/**', route => {
    if (!block) return route.continue();
    failures++;
    return route.abort();
  });
  await page.goto('/start/handbook');
  await page.waitForSelector('html[data-has-hydrated=true]');
  const trigger = page.locator('[aria-keyshortcuts]').first();
  block = true;
  await trigger.click();
  const input = page.getByRole('combobox');
  await input.fill('拟建设');
  await expect(page.getByText('重试', {exact: true})).toBeVisible();
  expect(failures).toBeGreaterThan(0);
  block = false;
  await page.getByText('重试', {exact: true}).click();
  await expect.poll(() => page.locator('[role=option]').count()).toBeGreaterThanOrEqual(2);
  await expect(input).toHaveValue('拟建设');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('搜索超时后迟到的索引只能服务当前查询，键盘移动不能改变排序和高亮', async ({page}) => {
  await page.goto('/start/handbook');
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
  await input.fill('拟建设');
  await retry.click();
  release();
  const rows = page.getByRole('option');
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(2);
  const count = await rows.count();
  await expect(input).toHaveValue('拟建设');
  const original = await rows.allTextContents();
  const hits = await rows.locator('mark').allTextContents();
  expect(hits.length).toBeGreaterThan(0);
  expect(hits.every(s => s === '拟建设')).toBe(true);
  for (const [key, n] of [['ArrowUp', count - 1], ['ArrowDown', 0], ['ArrowDown', 1]] as const) {
    await input.press(key);
    await expect(rows.nth(n)).toHaveAttribute('aria-selected', 'true');
    expect(await rows.allTextContents()).toEqual(original);
    expect(await rows.locator('mark').allTextContents()).toEqual(hits);
  }
  await expect(retry).toHaveCount(0);
});

test('导出遇到读取故障先告知用户，恢复访问后可重新下载完整记录', async ({page}) => {
  await page.goto('/start/handbook');
  await page.waitForSelector('html[data-has-hydrated=true]');
  await page.getByRole('button', {name: '偏好与本地记录'}).click();
  await page.getByText('下次保留阅读和清单进度').click();
  await page.getByText('查看本地记录', {exact: true}).click();
  await page.evaluate(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === 'goodloop.v1.reading') throw Error('storage failure');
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
  expect(JSON.parse(readFileSync(file!, 'utf8')).records.reading.doc).toBe('handbook');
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
  await page.goto('/start/handbook');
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

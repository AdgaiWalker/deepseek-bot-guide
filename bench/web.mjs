import {chromium} from 'playwright';
import {channel, args} from '../tests/support/chromium.mjs';
import assert from 'node:assert/strict';

// Keep browser profiles isolated and compare only explicitly supplied loopback sites.
const origins = [process.env.GOODLOOP_BASE_URL ?? 'http://127.0.0.1:3000', process.env.GOODLOOP_OLD_URL].filter(Boolean);
for (const url of origins) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  assert.equal(new URL(url).protocol, 'http:');
}
const browser = await chromium.launch({channel, args});
const samples = [];
try {
  for (const limited of [false, true]) {
    for (let i = 0; i < 9; i++) for (const url of i % 2 ? [...origins].reverse() : origins) {
      const page = await browser.newPage({viewport: {width:1280,height:800}, reducedMotion: 'reduce'});
      if (limited) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions',
          {offline: false, latency: 85, downloadThroughput: 1500000, uploadThroughput: 750000});
      }
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector('#world[data-ready=true]')) return;
          performance.mark('scene-ready');
          observer.disconnect();
        });
        observer.observe(document, {childList:true, subtree:true, attributes:true});
      });
      await page.goto(url);
      await page.waitForSelector('#world[data-ready=true]');
      await page.evaluate(() => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector('[role=option] mark')) return;
          performance.mark('match');
          observer.disconnect();
        });
        observer.observe(document, {childList:true, subtree:true});
        performance.mark('search');
        document.querySelector('button[aria-keyshortcuts]').click();
      });
      await page.getByRole('combobox').fill('子目录');
      await page.waitForSelector('[role=option] mark');
      assert.equal(await page.locator('[role=option]').count(), 4);
      const values = await page.evaluate(() => {
        const start = key => performance.getEntriesByName(key)[0].startTime;
        return {fcp:start('first-contentful-paint'), ready:start('scene-ready'), search:start('match')-start('search')};
      });
      samples.push({url, limited, ...values});
      await page.close();
    }
  }
} finally {await browser.close();}
for (const limited of [false,true]) for (const url of origins) {
  const rows = samples.filter(s => s.url === url && s.limited === limited);
  assert.equal(rows.length, 9);
  const metric = key => {
    const sorted = rows.map(r => r[key]).sort((a,b) => a-b);
    assert(sorted.every(n => Number.isFinite(n) && n > 0));
    return sorted[4].toFixed(1);
  };
  console.log(url, limited ? '85ms / 1.5MB/s' : 'local', '9 runs, median ms',
    {fcp:metric('fcp'), ready:metric('ready'), search:metric('search')});
}

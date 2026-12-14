import {channel, args} from './tests/support/chromium.mjs';
import {defineConfig} from 'playwright/test';

const baseURL = process.env.GOODLOOP_PREVIEW ?? 'http://127.0.0.1:4793';
if (new URL(baseURL).hostname !== '127.0.0.1') throw Error('Browser tests require a local preview');
export default defineConfig({
  testDir: './tests/browser',
  timeout: 90_000,
  workers: 1,
  use: {baseURL, reducedMotion: 'reduce', channel,
    launchOptions: {args}},
  webServer: process.env.GOODLOOP_PREVIEW ? undefined : {command: 'pnpm serve --port 4793', url: baseURL},
});

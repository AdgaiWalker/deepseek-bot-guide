import {serve} from '@hono/node-server';
import {resolve} from 'node:path';
import {createStudioApp} from './app.ts';
import {LocalSandboxRepoGateway} from './local-sandbox.ts';

const port = Number(process.env.PORT || 4176);
const repoDir = resolve(process.env.LOCAL_DEV_REPO_DIR || '..');
const studioOrigin = (process.env.STUDIO_ORIGIN || 'http://127.0.0.1:4175').replace(/\/+$/, '');
const canPush = process.env.LOCAL_DEV_CAN_PUSH !== 'false';

const app = createStudioApp({
  gateway: new LocalSandboxRepoGateway(repoDir, canPush),
  envOverride: {
    STUDIO_ORIGIN: studioOrigin,
    DEV_AUTH_ENABLED: 'true',
    SESSION_SECRET: process.env.SESSION_SECRET || 'local-e2e-session-secret-32-bytes-minimum',
  },
});

serve({fetch: app.fetch, port, hostname: '127.0.0.1'}, () => {
  console.log(JSON.stringify({ready: true, port, repoDir, studioOrigin, canPush}));
});

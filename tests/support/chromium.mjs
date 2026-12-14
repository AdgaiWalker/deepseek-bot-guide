import {existsSync} from 'node:fs';

// All local checks use an isolated profile. CI installs its own Chromium.
export const channel = process.env.PW_CHANNEL ??
  (!process.env.CI && existsSync('/Applications/Google Chrome.app') ? 'chrome' : undefined);
export const args = ['--enable-unsafe-swiftshader'];

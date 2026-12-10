import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import {buildNavbarFromTree, goodloopTree} from './src/goodloop-tree.ts';

const baseUrl = '/';
const navbar = buildNavbarFromTree(goodloopTree);
const logo = 'img/goodloop.svg';

const config: Config = {
  title: navbar.title,
  tagline: '把繁琐的工作交给 Bot，把精力留给探索。',
  url: 'https://goodloop.si',
  baseUrl,
  favicon: logo,
  trailingSlash: false,
  onBrokenLinks: 'throw',
  markdown: {
    format: 'detect',
  },
  plugins: ['./plugins/knowledge/index.ts'],
  i18n: {
    defaultLocale: 'zh-Hans',
    locales: ['zh-Hans'],
    localeConfigs: {'zh-Hans': {htmlLang: 'zh-CN'}},
  },
  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: 'start',
          sidebarPath: './sidebars.ts',
          sidebarCollapsed: false,
        },
        blog: false,
        theme: {customCss: './src/css/custom.css'},
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    navbar: {
      title: navbar.title,
      logo: {src: logo, alt: ''},
      items: navbar.items,
    },
    footer: {
      copyright: `<a href="${baseUrl}llms.txt">给 AI 的站点索引</a>`,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;

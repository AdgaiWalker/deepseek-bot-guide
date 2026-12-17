import remarkBreaks from 'remark-breaks';
import {docBase, firstLesson} from './src/handbook-navigation.ts';
import scenePreload from './plugins/scene-preload.ts';
import {languages, localeConfigs} from './src/domain/languages.ts';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import reading from './plugins/reading.ts';
import {buildNavbarFromTree, goodloopTree} from './src/goodloop-tree.ts';

const baseUrl = '/';
const navbar = buildNavbarFromTree(goodloopTree);
const localeDropdown = {type: 'localeDropdown', position: 'right'} as const;
const githubIndex = navbar.items.findIndex(item => 'className' in item && item.className === 'header-github-link');
const navbarItems = githubIndex >= 0
  ? [...navbar.items.slice(0, githubIndex), localeDropdown, ...navbar.items.slice(githubIndex)]
  : [...navbar.items, localeDropdown];
firstLesson();
const logo = 'img/goodloop.svg';

const locale = process.env.DOCUSAURUS_CURRENT_LOCALE;
const config: Config = {
  title: locale && locale !== 'zh-Hans' ? 'Goodloop' : navbar.title,
  tagline: '繁琐交给 AI，想象留给你',
  url: 'https://goodloop.si',
  baseUrl,
  favicon: logo,
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: {
    format: 'detect',
  },
  plugins: ['./plugins/knowledge/index.ts', reading, scenePreload],
  i18n: {
    defaultLocale: 'zh-Hans',
    locales: languages,
    localeConfigs,
  },
  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: docBase,
          sidebarPath: './sidebars.ts',
          sidebarCollapsed: false,
          remarkPlugins: [remarkBreaks],
        },
        blog: false,
        theme: {customCss: './src/css/custom.css'},
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    image: 'img/og-card.png',
    metadata: [{name: 'twitter:card', content: 'summary_large_image'}],
    colorMode: {respectPrefersColorScheme: true},
    navbar: {
      title: navbar.title,
      logo: {src: logo, alt: ''},
      items: navbarItems,
    },
    footer: {
      copyright: `<a href="${baseUrl}llms.txt">给 AI 的站点索引</a>`,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;

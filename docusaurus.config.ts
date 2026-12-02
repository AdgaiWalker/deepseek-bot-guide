import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const config: Config = {
  title: 'DeepSeek Bot 新手指南',
  tagline: '从安装 DeepSeek Bot 开始。',
  url: 'https://goodloop.si',
  baseUrl: '/',
  trailingSlash: false,
  onBrokenLinks: 'throw',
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
        },
        blog: false,
        theme: {customCss: './src/css/custom.css'},
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    navbar: {
      title: 'DeepSeek Bot 新手指南',
      items: [
        {to: '/start/install', label: '安装指引', position: 'right'},
        {to: '/start/first-task', label: '首课框架', position: 'right'},
        {
          href: 'https://github.com/AdgaiWalker/deepseek-bot-guide',
          position: 'right',
          className: 'header-github-link',
          'aria-label': 'GitHub 源码',
        },
      ],
    },
    footer: {
      copyright: '<a href="/llms.txt">给 AI 的站点索引</a>',
    },
  } satisfies Preset.ThemeConfig,
};

export default config;

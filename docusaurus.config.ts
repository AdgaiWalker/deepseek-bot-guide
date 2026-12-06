import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const baseUrl = '/';

const config: Config = {
  title: 'DIYBOT 工作手册',
  tagline: '把繁琐的工作交给 Bot，把精力留给探索。',
  url: 'https://goodloop.si',
  baseUrl,
  trailingSlash: false,
  onBrokenLinks: 'throw',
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
      title: 'DIYBOT 工作手册',
      items: [
        {type: 'search', position: 'left'},
        {
          label: 'Prompt 手册',
          position: 'right',
          items: [
            {to: '/start/handbook', label: '手册说明'},
            {to: '/start/first-task', label: '入门', activeBaseRegex: '^/start/(first-task|install)/?$'},
            {to: '/start/apprentice', label: '学徒'},
            {to: '/start/advanced', label: '高手', activeBaseRegex: '^/start/(advanced|review-bot)/?$'},
          ].map(item => ({...item, className: 'handbook-entry'})),
        },
        {to: '/start/information', label: '信息', position: 'right'},
        {to: '/start/tools', label: '工具', position: 'right'},
        {to: '/start/log', label: '日志', position: 'right'},
        {
          href: 'https://github.com/AdgaiWalker/deepseek-bot-guide',
          position: 'right',
          className: 'header-github-link',
          'aria-label': 'GitHub 源码',
        },
      ],
    },
    footer: {
      copyright: `<a href="${baseUrl}llms.txt">给 AI 的站点索引</a>`,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;

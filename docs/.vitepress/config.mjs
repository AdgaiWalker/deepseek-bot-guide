import { defineConfig } from 'vitepress'

export default defineConfig({
  lang: 'zh-CN',
  title: 'DeepSeek Bot 新手指南',
  description: '从安装 DeepSeek Bot 开始。',
  base: '/',
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: '安装指引', link: '/start/install' },
      { text: '首课框架', link: '/start/first-task' }
    ],
    socialLinks: [
      {
        icon: 'github',
        link: 'https://github.com/AdgaiWalker/deepseek-bot-guide',
        ariaLabel: 'GitHub 源码'
      }
    ],
    sidebar: {
      '/start/': [{
        text: '开始使用',
        items: [
          { text: '安装指引', link: '/start/install' },
          { text: '首课框架', link: '/start/first-task' }
        ]
      }]
    },
    outline: { label: '本页', level: 2 },
    docFooter: { prev: '上一篇', next: '下一篇' },
    footer: {
      message: '<a href="/llms.txt">给 AI 的站点索引</a>'
    },
    sidebarMenuLabel: '教程目录',
    returnToTopLabel: '回到顶部',
    darkModeSwitchLabel: '切换外观',
    lightModeSwitchTitle: '切换到浅色',
    darkModeSwitchTitle: '切换到深色'
  }
})

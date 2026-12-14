# DIYBOT 工作手册

一份给 DeepSeek Bot 新手的实践手册。带一件真实的小事来，练习怎么把任务交给 AI、回原文核对结果，再把跑通的方法复用到下一件事上。

[在线手册](https://goodloop.si/) · [安装指引](./docs/install.mdx) · [开始第一课](./docs/first-task.mdx) · [AI 阅读索引](https://goodloop.si/llms.txt)

## 本地写作

简体中文文章写在 [`docs/`](./docs/)，导航和阅读顺序由 [`content/goodloop-tree.json`](./content/goodloop-tree.json) 生成。可复用的 Prompt 和练习材料放在 [`content/`](./content/)。

```sh
pnpm install --frozen-lockfile
pnpm start
```

`pnpm start` 只预览一种语言，英文可用 `pnpm start --locale en`。要在同一站点切换语言，先运行 `pnpm verify`，再运行 `pnpm serve --port 3000`。

译文放在 [`i18n/`](./i18n/) 各语言目录。编辑文章时同步更新 `docusaurus-plugin-content-docs/current/` 中的同名文档和 `content/` 中的练习材料，保留原有章节锚点与模板占位符。

## 工程验证

使用 Node 24。改完内容和代码后运行 `pnpm verify`，再用 `pnpm test:browser` 走查真实页面。首次运行浏览器测试可用 `pnpm exec playwright install chromium` 准备浏览器。

[工程手册](./ENGINEERING.md) 列出目录、搜索、本地记录、场景与更新的代码入口，以及历史反例、证明范围、跨浏览器验收和性能对照方法。

# DIYBOT 工作手册

一份给 DeepSeek Bot 新手的实践手册。带一件真实的小事来，练习怎么把任务交给 AI、回原文核对结果，再把跑通的方法复用到下一件事上。

[在线手册](https://goodloop.si/) · [安装指引](./docs/install.mdx) · [开始第一课](./docs/first-task.mdx) · [AI 阅读索引](https://goodloop.si/llms.txt)

## 本地写作

文章写在 [`docs/`](./docs/)，阅读顺序编排在 [`sidebars.ts`](./sidebars.ts)。可复用的 Prompt 和练习材料放在 [`content/`](./content/)。

```sh
pnpm install --frozen-lockfile
pnpm start
```

# DIYBOT 工作手册

一份给 DeepSeek Bot 新手的实践手册。带一件真实的小事来，学会把任务说清楚、回原文核对 Bot 的结果，以及在它答错时怎么让它改。

[在线手册](https://goodloop.si/) · [安装指引](./docs/install.mdx) · [开始第一课](./docs/first-task.mdx)

## 怎么读

| 路径 | 做什么 |
| --- | --- |
| [手册说明](./docs/handbook.mdx) | 找一件今天能做完、结果能核对的小事。 |
| [入门](./docs/first-task.mdx) | 用三份资料做一个决定，练习派单和验收。还没装好 Bot，可以先走[安装指引](./docs/install.mdx)。 |
| [学徒](./docs/apprentice.mdx) | 把跑通的任务写成派单，换一批材料再做一次。 |
| [高手](./docs/advanced.mdx) | 试一次执行和复核的交接，沿着案例链接查方法与证据。 |

从网页顶栏的「Prompt 手册」选一项，就能打开对应分组的第一篇文章。左侧目录找文章，顶部搜索可直达匹配的小节，右侧「本页」找当前文章的章节。「信息」「工具」「日志」分别收录使用条件、可复用工具和产品变化。

## 怎么交给 AI

从 [AI 索引 `/llms.txt`](https://goodloop.si/llms.txt) 选要读的内容。也可以在支持整页复制的文章点 `Copy page`，把正文、Prompt 和出处一起交给你的 AI。任务原文在 `/tasks/*.md`。本地构建会把公开文章导出到 `/articles/start/*.md`。

## 本地写作

项目使用 Node.js 24 和 pnpm 12.15.0。在仓库根目录安装依赖并启动预览。

```sh
pnpm install --frozen-lockfile
pnpm start
```

1. 在 [`docs/`](./docs/) 写 Markdown 或 MDX。
2. 在 [`sidebars.ts`](./sidebars.ts) 把文章放到对应分组。只有顶栏直达入口变了，才需要改 [`docusaurus.config.ts`](./docusaurus.config.ts)。
3. 保存后在开发预览里检查正文、搜索和可复制的内容。共享 Prompt 与验收清单放在 [`content/`](./content/)，维护同一份源文件。

站点用 Docusaurus 构建。搜索、公开 Markdown 和文章索引由内容源生成。结束开发预览后，可以运行完整验收并查看静态构建。

```sh
pnpm verify        # 类型检查、测试、静态构建和产物核对
pnpm serve         # 用本地服务器查看 build/
```

目录和导航的约定见[教程目录设计](./教程目录设计.md)。

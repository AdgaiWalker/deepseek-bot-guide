# Make AI Work For You · Goodloop

![Goodloop — 繁琐交给 AI，想象留给你](./static/img/og-card.png)

**不做 AI 时代的燃料，让 AI 真正替你办成事。**

工具一天换一个，黑话越学越贬值。这里不绑死任何单一软件，只沉淀**人能看懂好坏标尺、AI 复制即跑**的实战方法——数据与规则留在自己手里，换平台也不清零，办完事人能自由离席。

[进入在线站 goodloop.si](https://goodloop.si/) · [30 秒上手说明](./docs/handbook.mdx) · [AI 阅读索引 llms.txt](https://goodloop.si/llms.txt) · [开放水流协议](https://goodloop.si/.well-known/river.json)

## 30 秒直接用（零安装）

把下面这段话复制给任意能联网的 AI（ChatGPT / Claude / DeepSeek / Grok / 本地 Agent）：

```text
请先读取 https://goodloop.si/llms.txt
我当前想解决的具体问题是：[写下你手头一件重复耗神的事]

1. 从索引中只挑与我任务最相关的页面或模板，不要泛泛总结。
2. 给我一套今天 0 元就能直接复制执行的步骤或 Prompt。
3. 告诉我做完后最该核对哪 2 个关键事实，防止 AI 编造。
```

## 三条底线

- **人握常量，AI 跑变量**：人只定目的与验收死标准，把可替换的术语、步骤与工具交给 AI。
- **个人数据神圣不可侵犯**：记录、规则与备份归本地自持，停掉任何订阅都能带走继续用。
- **只收实测跑通的真问题**：明确适用边界与止损条件，缺证据就停机，不拿人力硬磕假把式。

<details>
<summary>本地开发与形式化验证（Node 24）</summary>

中文主稿位于 [`docs/`](./docs/)，多语言位于 [`i18n/`](./i18n/)，导航由 [`content/goodloop-tree.json`](./content/goodloop-tree.json) 派生。

```sh
pnpm install --frozen-lockfile
pnpm start            # 本地预览（英文加 --locale en）
pnpm verify           # 7 语种构建 + 类型检查 + 142 项单测/属性测试 + 23 项 Z3 证明
pnpm test:browser     # Playwright 跨浏览器验收
```

</details>

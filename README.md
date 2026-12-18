# Make AI Work For You · Goodloop

[![Goodloop — 繁琐交给 AI，想象留给你](./static/img/og-card.png)](https://goodloop.si/)

**繁琐交给 AI，想象留给你 · Leave the routine to AI. Imagine the rest.**

[goodloop.si](https://goodloop.si/) · [English Site](https://goodloop.si/en/) · [30s Start](./docs/handbook.mdx) · [`llms.txt` Index](https://goodloop.si/llms.txt) · [`stream-river/v1` Manifest](https://goodloop.si/.well-known/river.json)

工具一天换一个，追术语只会越追越累。Goodloop 不绑死任何单一软件，只沉淀**人能看懂验收标准、AI 读完就能直接执行**的实战做法——记录与规则留在本地自己手里，换工具也不清零，办完事人能自由离席。

Tools change every week; chasing jargon burns attention without leaving assets. Goodloop is a tool-agnostic, dual-readable (human + `llms.txt`) field guide where **humans hold the direction and verification rubric, AI runs the replaceable steps, and your records stay yours**.

## 30 秒直接用 · Use in 30 Seconds (Zero Install)

把下面这段话复制给任意能联网的 AI（ChatGPT / Claude / DeepSeek / 本地 Bot 或 Agent）：

```text
请先读取 https://goodloop.si/llms.txt
我当前想解决的具体问题是：[写下你手头一件重复耗神的事]

1. 从索引中只挑与我任务最相关的页面或记录，不要泛泛总结。
2. 给我一套今天 0 元就能直接执行的步骤或 Prompt，缺依据的地方直接标出。
3. 告诉我做完后最该回原文核对哪 2 个关键事实，防止编造。
```

<details>
<summary>English prompt (copy into ChatGPT, Claude, DeepSeek, or any web-enabled Agent)</summary>

```text
Read https://goodloop.si/en/llms.txt first.
The concrete task I want to get off my plate today is: [describe one repetitive task and the materials you have]

1. Pick only the pages or records from the index relevant to my task — skip generic summaries.
2. Give me a concrete step-by-step plan or prompt I can run today at zero cost, and flag any evidence gaps explicitly.
3. Tell me the 2 primary-source facts I should verify at the end so nothing is hallucinated.
```

</details>

## 三条原则 · Three Principles

- **人握方向，AI 跑步骤（Human Direction, AI Execution）**：人只定目标与验收死标准，把可替换的步骤交给机器；衡量好坏的标准只有一个——**人能否自由离席**，只在**信息安全、花钱、对外发言**三条不可逆边界回到人做决定。
- **个人数据神圣不可侵犯（Local Data Sovereignty）**：站点零账号、零 Cookie 追踪；阅读进度与核对清单全部存放在你自己的浏览器本地，随时导出 JSON 带走，停掉任何订阅都不归零。
- **源流开源，署名不灭（Open Streams, Sovereign Attribution）**：通过 `stream-river/v1` 协议连接独立创作者博客（如 [iwalk.pro](https://www.iwalk.pro)），文章汇入公共索引的同时永久保留原作者署名、回链与随时退出的权利。

## 5 分钟接入你的独立博客 · Connect Your Blog (`stream-river/v1`)

如果你也有独立博客、认同“用尽量少的精力做更有价值的事”，只需在你的站点根目录放一个静态 `/.well-known/river.json`，即可作为独立支流（Stream）与 Goodloop 双向汇流：

```json
{
  "contract": "stream-river/v1",
  "role": "stream",
  "stream": {
    "id": "your-blog-id",
    "name": "Your Blog Name",
    "origin": "https://your-blog.example"
  }
}
```

准备好后，从 [goodloop.si/about](https://goodloop.si/about) 点击 **接入你的博客** 提交一条记录即可，全文控制权与署名始终留在你自己的域名下。

## 开源与内容授权 · Dual License

- **软件源码（Software Code）**：[`src/`](./src/)、[`plugins/`](./plugins/)、[`scripts/`](./scripts/)、[`packages/`](./packages/)、[`worker/`](./worker/)、[`studio/`](./studio/)、[`proofs/`](./proofs/) 与测试配置采用 **[MIT License](./LICENSE)**。
- **文档与文字内容（Content & Media）**：[`docs/`](./docs/)、[`i18n/`](./i18n/)、[`content/goodloop-tree.json`](./content/goodloop-tree.json) 与 [`static/`](./static/) 采用 **[CC BY-NC-SA 4.0](./LICENSE-CONTENT)**——公开免费阅读，允许个人学习与署名非商业转发/改编，**禁止未经书面授权的商业使用**。

<details>
<summary>本地开发与形式化验证 · Local Development & Verification (Node 24)</summary>

中文主稿位于 [`docs/`](./docs/)，多语言位于 [`i18n/`](./i18n/)，导航由 [`content/goodloop-tree.json`](./content/goodloop-tree.json) 派生。

```sh
pnpm install --frozen-lockfile
pnpm start            # 本地预览（英文加 --locale en）
pnpm verify           # 7 语种构建 + 类型检查 + 单元/属性测试 + Z3 形式化证明
pnpm test:browser     # Playwright 跨浏览器验收
```

</details>

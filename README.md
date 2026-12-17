# DIYBOT 工作手册

[在线手册](https://goodloop.si/) · [手册说明](./docs/handbook.mdx) · [AI 阅读索引](https://goodloop.si/llms.txt)

## 开发与验证（Node 24）

简体中文文档位于 [`docs/`](./docs/)，多语言译文位于 [`i18n/`](./i18n/)，导航与阅读顺序由 [`content/goodloop-tree.json`](./content/goodloop-tree.json) 生成。

```sh
pnpm install --frozen-lockfile
pnpm start            # 预览单语言（英文加 --locale en）
pnpm verify           # 完整构建、类型、单测与形式化验证
pnpm test:browser     # Playwright 真实浏览器验收
```

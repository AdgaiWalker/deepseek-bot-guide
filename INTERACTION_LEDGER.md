# 交互统计账本 (Interaction Ledger · Goodloop Studio)

> **三大必授权动因与 L0–L4 梯度**：**`L0`** 系统静默承受（零弹窗/`0 Token`） · **`L1`** 手势隐式单次授权 · **`L2`** 预填作用域风险签批（认领风险即放行） · **`L3`** 高危不可逆显式确认（缺凭证 Fail-Closed） · **`L4`** 绝对物理底线（禁明文凭据入盘/入 Prompt、禁内网 SSRF，同意也阻断）。

## 1. 现行五元意图控制与按需显现契约

| 场景与意图 | 触发微行为（零打字点火） | 系统静默注入与自治预执行 | 人的操控手柄（手改硬锁 / 随时退场） | 三界驻车点 & 事件标识 |
| :--- | :--- | :--- | :--- | :--- |
| 登录独立控制面 | 点击唯一主入口 `#studio-primary-cta` | 静息态纯画布零废话；拉起 GitHub OAuth 弹窗，COOP 容错通过 `postMessage` + `BroadcastChannel` 自动回传密封 JWE | 随时可关闭弹窗或点击右上角退出清会话 | 外部 GitHub OAuth 授权 · `studio.auth_login` |
| 编辑原生文档 | 在文档区键入修改 | 锚点与 MDX 正常时静默无噪；一旦修改变脏（`data-user-dirty`）立即浮现「保存 / 还原」，异常时即时标红缺失锚点或语法错误 | 脏输入硬锁防刷新覆写；按「还原」毫秒无损撤销 | 单 Commit 写入 GitHub 仓库 · `studio.save_doc` |
| 新建页面或分组 | 点击侧栏 `FilePlus` / `FolderPlus` 图标 | 静息态彻底隐藏表单；点击就地展开行内表单，带 WebKit 500ms IME 守卫与 `noValidate` 首项聚焦校验 | 按 `Esc` 或点击取消立即退场 | 写入目录树与新文档 · `studio.create_doc` |
| 扫描与收录水流文章 | 切入「水流」Tab / 点击文章行 | 切换 Tab 即隐式触发自动扫描（免二次点击），骨架屏平滑占位；支流管理抽屉平时收起；点击文章直入成稿预览，源码与自定义 slug 按需展开 | 随时 `ArrowLeft` 返回列表；确认前零写库副作用 | 单 Commit 收录至 `docs/` 与树 · `studio.ingest_item` |
| 移出大河收录页 | 在水流只读页点击「移出」 | 行内展开 L3 确认离合器（`确认移出` / `取消`），取消零请求 | 取消即收起，无损保留页面 | L3 破坏性删档，服务端 `confirm: true` Fail-Closed · `studio.delete_doc` |

## 2. Harness 内外动作与 L0–L4 授权边界全量盘点

| 授权等级 | 触及动因 | 用户交互动作 / 系统承受职责 | 绑定后端路由、能力与前端出口（100% 穷举） | 授权凭证与拒权/异常回退机制 |
| :--- | :--- | :--- | :--- | :--- |
| `L0` 系统静默承受 | 无新增风险（`0 Token`） | AST 实时编译预览、受保护锚点检查、MDX 预检、脏锁保护、Tab 标题同步 | 前端纯函数 `@stream-river/core` | 零弹窗打扰、零外部写操作 |
| `L1` 手势隐式授权 | 单次只读跨界 | 切换「水流」Tab 自动扫描支流清单、查看文档详情、拉取上游 `portable.md` | `GET /api/repo/state`、`GET /api/repo/doc/:docId`、`POST /api/streams/scan` | 单次切换即只读探测；失败保留界面不阻断 |
| `L2` 预填作用域签批 | 对外写入仓库 | 保存文档编辑、新建页面/分组、登记新水流、确认收录文章 | `POST /api/repo/mutate`（`save_doc` / `create_doc` / `update_tree` / `update_streams` / `ingest_stream_item`） | 显式点击主按钮 + `confirm: true`；Maintainer 直推 / 协作者自动 PR |
| `L3` 高危不可逆确认 | 破坏性移出/删档 | 移出大河收录页或撤回文章 | `POST /api/repo/mutate`（`delete_doc`, `deleteFile: true`） | 行内二次确认 + 服务端 `confirm: true` + 受保护锚点文档禁删 |
| `L4` 不可越界物理底线 | 防 SSRF / 防越权 / 防泄密 | 拦截私网/回环/云元数据 URL、拦截未配置 `SESSION_SECRET`、拦截非法 `event.origin` | `assertSafePublicHttpsUrl`、`unsealSession`、`RiverStudioEmbed` origin 校验 | 硬拒绝 `400/401/503`，同意亦不可绕过 |

## 3. UX/UI 跨界授权与系统承受状态流向图

```mermaid
flowchart TD
    subgraph S1["1. 用户自然微行为层"]
        U_ACT["自然手势: 切水流 Tab / 编辑正文 / 点文章行"]
        U_ABORT["刹车退场: Esc / 还原 / 返回 / 取消移出"]
    end
    subgraph S2["2. Harness 内系统静默承受层 (L0 · 0 Token · L4 底线)"]
        S_DET["静默 AST 预检 · 锚点守恒 · 脏值硬锁"]
        S_FLOOR["L4 物理底线 (SSRF 拦截 · origin 强校验 · 无明文凭据)"]
    end
    subgraph S3["3. 三界风险授权闸门 (L1 / L2 / L3)"]
        G_AUTH["L1 切页只读扫描 · L2 显式提交 · L3 行内二次确认移出"]
    end
    subgraph S4["4. Harness 外受控执行与无损回退"]
        EXEC_OK["单 Commit 原子写入或 PR -> 状态轻提示"]
        FALLBACK["即时收起控件 -> 保留现场与零副作用回退"]
    end
    U_ACT --> S_DET --> S_FLOOR
    S_FLOOR -->|"L0 本地消化"| EXEC_OK
    S_FLOOR -->|"跨界只读/写入"| G_AUTH
    G_AUTH -->|"确认放行"| EXEC_OK
    G_AUTH -->|"取消或拦截"| FALLBACK
    U_ABORT --> FALLBACK
```

## 4. 否决墓碑表（Anti-Pattern Tombstones · 防回退硬禁令）

> 新会话动刀前必读：以下方案经实战证伪已砍除，除非第 5 节对应假设被真实数据推翻，严禁以任何形式加回代码。`ux_e2e.py audit <url> --ledger <本文件>` 将直接在真实浏览器中执行第四列断言。

| 墓碑编号 | 已否决反模式（禁止回退） | 认知损耗根因 | 机器断言 (`rule:selector`) |
| :--- | :--- | :--- | :--- |
| `TB-01` | 灰底衬底 + 居中圆角白卡片套小卡与双框按钮套娃 | 外框卡片喧宾夺主，破坏阅读呼吸感与单闭合边框原则 | `borderless_shell:.studio-login-stage,.studio-canvas` |
| `TB-02` | 首屏静息态常驻展开新建表单、搜索框与支流登记表单 | 95% 浏览/编辑场景无需建档或筛选，常驻表单强收视觉注意力税 | `rest_hidden:.inline-creator,.streams-drawer,.inline-search` |
| `TB-03` | 登录主按钮被置灰锁死或埋在长篇说明文案后 | 阻断 3 秒盲看定位唯一核心入口 | `primary_enabled:#studio-primary-cta` |
| `TB-04` | 自定义校验表单遗漏 `novalidate` | 浏览器原生气泡截胡提交，破坏就地报错聚焦链路 | `form_novalidate:.studio-form` |

## 5. 体验假设与数据翻案阈值（Hypotheses & Thresholds）

| 假设编号 | 当前极简决策与假设 | 观测指标 | 保持现状条件 | 允许翻案阈值 |
| :--- | :--- | :--- | :--- | :--- |
| `HYP-01` | 切入「水流」Tab 自动扫描支流（假设进入即有查新意图） | 扫描后立即返回放弃率 `ui_abandon_rate` | `< 0.40` 或触发 `< 4` | `ui_abandon_rate >= 0.40 (min_triggers=4)` |
| `HYP-02` | 侧栏新建表单静息收起，仅点击图标按需显现 | 重复来回展开次数 `repeat_manual_count` | `< 3` 或样本 `< 5` | `repeat_manual_count >= 3 (min_episodes=5)` |
| `HYP-03` | 收录工作台默认纯成稿预览，源码与 slug 折叠至图标 | 3 秒直穿源码率 `fast_pierce_rate` | `< 0.40` 或样本 `< 5` | `fast_pierce_rate >= 0.40 (min_episodes=5)` |
| `HYP-04` | 桌面主画布左右保留 16% 留白以提升阅读省力度 | 窄内容区误点率 `dead_click_count` | `< 3` 或样本 `< 5` | `dead_click_count >= 3 (min_episodes=5)` |

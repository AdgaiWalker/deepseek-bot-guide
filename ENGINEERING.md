# Goodloop 工程手册

读者从「探索」进入首课，复制一份派单，回到原文核对，之后可以继续阅读。这条路径是改动后的第一条验收路径。首页的 3D、声音和更新提醒都可以单独失效。

## 从哪里改

| 要做的事 | 唯一来源与责任边界 | 先运行 |
| --- | --- | --- |
| 增减栏目或调整入门第一篇 | [目录](./content/goodloop-tree.json) 定义身份及次序。[校验规则](./src/domain/navigation.ts) 处理空组、重复文档和路由冲突。[构建适配器](./src/goodloop-tree.ts) 生成顶栏、侧栏。[浏览器导航](./src/handbook-navigation.ts) 按 ID 查栏目，不按译名猜。 | `node --test scripts/goodloop-tree.test.mts scripts/contracts.test.mts` |
| 修改正文、任务、复制与检索 | [构建插件](./plugins/knowledge/index.ts) 接收真实文档地址。[文章投影](./scripts/article-markdown.mts) 生成一份 Markdown，复制源和公开文件共用它。检索按相同章节生成。 | `pnpm verify` |
| 增加配置案例、读回或提醒 | [案例](./content/knowledge/team-preset.ts) 给出稳定 ID。[关系图](./plugins/knowledge/graph.ts) 解析唯一双入口，[读回](./plugins/knowledge/readbacks.ts) 只投影核对过的字段。[更新策略](./src/knowledge/updates.ts) 判断版本和依据，界面只消费结果。 | `pnpm test` 和 `pnpm prove` |
| 修改本地记录 | [数据格式](./src/domain/profile.ts) 决定哪些字段可以导出，[存储适配器](./src/knowledge/records.ts) 处理位置、通知、导入、回滚及清除。UI 负责确认和错误提示。 | `node --test scripts/storage.test.mts` 和 `node proofs/storage.mts` |
| 修改时段、花园或 3D | [时段与成长](./src/domain/landscape.ts) 独立于浏览器。[花园适配器](./src/components/World/visits.ts) 管理保存。[场景生命周期](./src/components/World/stage.ts) 统一处理首页和关于页的渲染、暂停、恢复和释放。 | `node --test scripts/world.test.mts scripts/experience.test.mts` 和 `pnpm test:browser` |

[依赖检查](./scripts/architecture.test.mts) 扫描 `src` 与 `plugins` 的 TypeScript 模块，检查相对导入、`@site` 路径、静态字符串形式的动态加载以及运行时循环。领域规则不读取浏览器状态，构建插件和知识处理层不引入界面组件，客户端不导入构建脚本。类型导入在编译后消失。任意运行时拼接的模块名不在此检查范围内。

## 复现

使用 Node 24 和 [package.json](./package.json) 指定的 pnpm。在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm exec playwright install chromium
pnpm test:browser
pnpm test:writing
```

`pnpm verify` 并行执行类型检查、Node 测试、证明和七种语言的构建，最后用 [站点校验](./scripts/verify-site.mjs) 读取产物。生成文件由构建共享，请按顺序运行多次构建。`pnpm test:browser` 会为现有产物启动本机预览。使用已有预览时，指定 `GOODLOOP_PREVIEW=http://127.0.0.1:3000`。浏览器测试使用隔离配置，复制用例通过模拟剪贴板核对文本。

[试写检查](./tests/writing.mjs) 在临时副本里启动独立开发服务器，先让搜索加载旧索引，再连续写入 12 个由固定种子生成的词。新正文首次出现在 DOM 时马上触发复制，比对同版 Markdown 并检查能否搜到新词所在的具体章节。测试结束时关闭服务器并移除测试副本。开发模式把相邻的正文和索引变更合并到一次热更新，并使用逐次排序，生产构建才生成预排序表。160 毫秒的文件监听窗口用于合并相邻变更，无法保证任意 I/O 延迟下的原子更新。

```sh
# 在支持 WebGL 2 的环境复测三种引擎
pnpm exec playwright install chromium firefox webkit
CI=1 pnpm exec playwright test --browser=all

# 只看特定反例
node --test --test-name-pattern='单点失败|截断' scripts/storage.test.mts
pnpm test:browser -g '离线又存|首屏加载|落日标语'
```

属性测试固定随机种子。出错时 fast-check 会打印 `seed`、`path` 和收缩后的最小输入。先保留能失败的样例，再修实现，最后重跑整个生成域。用例包含固定样例时，运行总数要为生成输入留出名额。页面、控件、证据、样例、清单和搜索结果都要先确认非空。

## 可追溯的历史问题

本轮检查了截至 `13cc616` 的 27 个可见提交、历史验收记录和改造开始时的工作区。下面列的是可复现的行为约束。初始化、文字记录和部署事件保留为历史，外部模型结论、未记录的故障和托管平台行为没有转成虚构用例。

| 来源 | 必须持续成立的行为 | 可执行证据 |
| --- | --- | --- |
| `f633e41`、`2093655`、`06c898a` | A、B、C 任意排列与换行仍得到同一份首课派单。来源和占位符不能空缺或重复。原文保留脱敏提醒，空模板只有三处待填。 | [材料排列和缺项](./scripts/prepare-content.test.mts) · [随机材料和围栏](./scripts/contracts.test.mts) |
| `9e9c4ba`、`fa1b124` | 整页链接绑定当前原点。复制三秒未确认时能手动继续。请求乱序、失焦、卸载和迟到的响应都不能抢回焦点或修改新状态。 | [三个复制入口与响应顺序](./tests/browser/tasks.spec.ts) · [反馈真值表](./proofs/invariants.mts) |
| `8d869f7`、`8dc5a33` | 日志和复核配方追到同一路径。四种已读回配置与范围一致，额外字段不公开。两份读回必须指向不同文件。 | [SQL 样本](./knowledge-sample/verify.test.mts) · [投影和缺边](./scripts/content-pipeline.test.mts) · [图穷举](./proofs/graph.mts) |
| `b0603e9`、`4e8ceb2`、`1950487` | 移动子目录、显式和重复锚点、Setext 标题、围栏中的示例、查询参数与部署前缀保持可追溯。连续修订后搜索、复制与 AI 原文使用同版内容。 | [生成输入](./scripts/contracts.test.mts) · [连续修订](./scripts/content-pipeline.test.mts) · [拼写与摘要](./scripts/site-search.test.mts) |
| `c462056`、`1950487`、`55cf44c` | 生成文件不会被提交。特定会话操作需有固定版本依据。规范化换行、Unicode 和 JSON 键顺序不影响校验，实际工作流摘要与公开签名匹配。 | [仓库约束](./scripts/repository.test.mts) · [工作流](./scripts/bot-node.test.mts) |
| `387987a`、`7e1749e`、`0a4c6af` | 栏目身份与语言和标题分离，目录编号有序。入口重新展开侧栏。品牌、搜索和菜单不相撞，切换语言时保留当前文档和章节。 | [目录投影](./scripts/goodloop-tree.test.mts) · [布局和焦点](./tests/browser/layout.spec.ts) · [跨语言](./tests/browser/tasks.spec.ts) |
| `7d8612b`、`529e2c0`、`13cc616` | 路牌埋在草地，牌面与点击区跟随同一相机。点击 Loop 无需开环境音。脚本、WebGL 或音频故障后仍能进入首课。 | [几何与成长](./scripts/world.test.mts) · [浏览器故障注入](./tests/browser/recovery.spec.ts) |
| 本轮开始前的本地改动 | 继续阅读仅消费一次恢复请求。相同版本的清单可跨语言复用，搜索词按语言留在标签页。个人名片只由关于页展示和保存。 | [本地记录](./tests/browser/records.spec.ts) · [各语言页面](./tests/browser/layout.spec.ts) · [构建产物](./scripts/verify-site.mjs) |

### 新找到的反例

| 触发方式 | 修正与复测 |
| --- | --- |
| 切换进度保存位置时读取失败，或者导出中途遇到无权限读取的字段 | 区分空值与异常。迁移先保存原始值，单点失败时逆序回滚。导出失败时停止下载并说明原因。清除会分别尝试两个存储区。 |
| 备份缺少主题、清单下标越界，或版本号包含大量前导零 | 必须显式给出主题或 `null`。导入前检查真实文档、清单版本和长度。三段版本号每段限 16 位且必须为安全整数。 |
| 63 个单元后跟一个需要两单元的字符，或 Markdown 链接采用 `../ref.mdx?source=nav#details` | 截断搜索词和摘要时保留完整代理对。路径映射保留查询与片段，围栏示例不改写。 |
| 两条证据指向同一文件、额外或重复的第三条证据、空白配置、`1..2` | 构建检查读回内容和独立来源，运行时只接受恰好匹配的两条依据及合法三段版本。见[更新属性](./scripts/update-policy.test.mts)。 |
| 缓存标为有变化、网络迟到、取消关注、离线同时无法保存 | 信封只读取这一次核验的结果。写失败仍显示当前检查结论并可重试。网络失败或证据不足保留上次核验时间。 |
| 备份顶层或嵌套含 `__proto__` / `constructor` 等原型键、额外键或非普通对象（如 `Date` / `Map`），`reading.anchor` 设为原型键导致偏好面板泄露原生函数文本 | [档案校验](./src/domain/profile.ts) 用自有键与普通原型检查 `strict()` 包装并核对 `reading.anchor`，[偏好面板](./src/components/Preferences.tsx) 加 `Object.hasOwn` 守卫。见[存储属性](./scripts/storage.test.mts)。 |
| `matchExcerpt` 从匹配起点而非终点找句末标点且未保底 `matchEnd`，导致含标点或长词被拦腰截断（如 `测试。后`、`v1. 2`）；`editDistance` 用未钳位 `Uint8Array` 在长度 ≥ 256 时模 256 溢出产生误命中 | 从 `matchEnd` 起搜索句末并强制 `end >= matchEnd`；[搜索引擎](./src/knowledge/site-search.ts) 改用 `Uint16Array` 并将初始化与 DP 单元钳位在 `max + 1`。见[搜索属性](./scripts/site-search.test.mts)独立 Wagner-Fischer 预言机与 Z3 证明 17a/17b。 |
| 栏目侧栏 ID 使用 `constructor` / `toString` / `prototype` 绕过保留名检查 | [目录规则](./src/domain/navigation.ts) 拒绝 `guide`、`prototype` 及 `Object.prototype` 全部原型键。 |
| `watch.read` / `ignored` 以 `'0.4.7'` 对比 `'v0.4.7'` 重复弹窗，存储读异常被当成取消关注，或主页 `<Letter>` 吞掉 `unsaved` 写删故障并在失败时卡住对话框 | [版本工具](./src/domain/version.ts) 提供 `sameVersion` 语义等价比较；[更新提醒](./src/components/UpdateNotice.tsx) 用 `readRecord` 区分缺值与读故障、`<Letter>` 消费并展示 `浏览器未能保存更改。` 且始终可由 `关闭` / `Esc` 退出。见[故障恢复](./tests/browser/recovery.spec.ts)。 |
| 懒加载 `Preferences` 在离线或静态分片失效时抛出未捕获 `ChunkLoadError` 整页崩溃，慢速加载时可与 `Cmd+K` 搜索框双层叠加且吞掉 `Esc` | [外观开关](./src/theme/ColorModeToggle/index.tsx) 改为静态导入 `Preferences`（仅打开时挂载，离线 0ms 响应不崩溃），与[偏好面板](./src/components/Preferences.tsx) 共同按 `dialog[open]` 互斥拦截叠层。见[本地记录](./tests/browser/records.spec.ts)。 |
| 无脚本（`javaScriptEnabled: false`）下 `@media (scripting: none)` 的 `article button` 优先级（`0,0,2`）低于 `.primary` / `.copyPage`（`0,1,0`），首课仍露出无效复制按钮 | [全局样式](./src/css/custom.css) 在 `@media (scripting: none)` 提升为 `article .theme-doc-markdown button`（`0,1,2`），并在[故障恢复](./tests/browser/recovery.spec.ts)断言首课与整页复制按钮隐藏。 |
| `skylight.ts` 用 `height < 540` 而 CSS 用 `max-height: 540px`，导致 `880×540` 视口韩语标语与落日 1px 边界相撞 | [天光模块](./src/components/World/skylight.ts) 改为 `height <= 540`，纳入 Z3 连续视口证明及 7 语种 `880×600` 浏览器测试。 |
| 软件渲染（CI SwiftShader）开启动画时单帧卡顿饿死点击，单次主线程抖动/切回标签页后慢帧迟滞过久，以及按需阴影在 `reducedMotion` / `quiet` 挥手结束或中途切换时永久冻结旧阴影 | [地形](./src/components/World/terrain.ts) 隐藏面/内柱裁剪与分桶视口剔除；[场景](./src/components/World/scene.ts) 导出 `shouldUpdateShadow`（减少动态每帧离散重绘及状态切换强制刷新阴影，经逐像素验证 0 残留）；[渲染周期](./src/components/World/stage.ts) 导出双帧迟滞与自适应探测 `stepPacer` 并在 `visibilitychange` / `quiet` 切换时复位；[花园](./src/components/World/garden.ts) 慢帧保留冲击帧。 |
| WebKit 点击语言链接先让菜单失焦，或中文首课在 320 像素宽度溢出 49 像素 | 按明确的外部焦点或外部点击收起。标题容器限制在阅读列之内，允许换行。 |
| 短屏的继续入口盖住时钟、落日挡住长译文、风车截获太阳的点击 | 将时间、路牌、Loop 与继续入口的中心命中纳入多尺寸测试，按场景比例修正太阳与风车位置。 |
| 开发模式刚保存文章，新正文已显示却复制到旧稿 | 合并相邻的热更新。试写检查先加载旧索引，随后在每次新正文可见的当下触发复制并核对搜索。 |
| Firefox 偶发已绘制但仍在等待页面加载 | 可选语音在页面加载后预取，用户更早点击时立即按手势播放。测试会故意挂起语音请求，确认首页和关于页仍能完成加载。 |

## 证明覆盖到哪里

[Z3 检查](./proofs/invariants.mts) 每次先确认前提存在解，再寻找违反结论的解。只有前提为 `sat` 且反例为 `unsat` 才通过。矛盾前提、求解超时和 `unknown` 都会失败。当前共有 **19 项 Z3 `SAT → UNSAT` 证明**和两组大规模穷举：

1. 直接调用生产函数构建真值表并证明：24 个整点到 5 个时段的完整唯一映射、复制反馈 16 种布尔组合的互斥穷尽性、`compareUpdate` 在 40 种证据序列上仅于两份互异读回时返回 `changed`。
2. 连续实数与整数代数证明：花朵成长单调幂等、种植容量与并列最近选择、路牌平坦带与海岸距离、花园实例缓冲容量、无溢出三段版本字典序与 `sameVersion` 等价关系、连续视口（`w ∈ [320, 3440], h ∈ [256, 1440]`）下风车与落日中心命中互斥且天体/机器人不越界、由相机俯角与漂移直接推导种花射线向下及海岸/山脊三次平滑边界（9a）并接续三步夹紧迭代与平坦草坪一步收敛（9b）、流星雨并发不超过 5 颗且天光缓冲不溢出、复制尝试令牌单调递增与至多结算一次、更新状态机严格对齐 `UpdateNotice.tsx`（读失败与写失败均置 `unsaved=1`，失配/退订不抹除旧告警，不闪现未核验缓存）、任意合法 UTF-16 字符串上摘要切分与 64 单元截断不产生孤立代理项、阅读滚动百分位舍入 `[0, 1]` 单调性与三步 `pending → consumed → empty` 单次恢复状态机、倒排索引差分编码无损往返与 `max+1` 钳位编辑距离 DP 任意长度无溢出等价（17a）及全部 `maxDist=1` 触发长度 `la ∈ [3..7], lb ∈ [2..8]` 的首尾鸽笼过滤零漏检（17b）。属性测试（82 项 Node 测试）再用真实函数对这些规律与独立 Wagner-Fischer 预言机、视口裁剪和慢帧节流进行随机覆盖。代数模型没有覆盖任意浮点舍入、GPU 驱动或全部屏幕尺寸。
3. [关系图穷举](./proofs/graph.mts) 为五类对象各取两个候选，枚举 16 条可能边的全部 65,536 种组合。用独立枚举的 32 种角色指派对照生产算法。1,696 组有唯一有效路径，63,840 组被拒绝。
4. [存储与状态机穷举](./proofs/storage.mts) 调用真实存储与更新函数：保存位置迁移 2,268 组（含 2,106 个单点故障）、导入覆盖与回滚 640 组（含 512 个单点故障）、6 类独立存储清除 48 组（含 42 个单点故障），以及更新状态机 BFS **112 个可达态与 414 条迁移**（分别真实触发 `readRecord` 读故障 **87 次**与 `setRecord` `setItem` 写故障 **87 次**，并验证 `unwatched`/`rebased` 失配不覆盖）。存储模型假设同一执行上下文同步运行，不涵盖进程崩溃、多个标签页并发写入和回滚时再次失败。

这些检查没有证明整站的全局活性、无死锁或线性一致性。网络和操作系统可以一直不给出答复。复制、索引和更新检查分别使用 3 秒、6 秒和 6 秒的超时，并提供恢复路径。

## 性能与规模复测

比较基线是本轮开始前的完整工作区快照，包含当时尚未提交的七种语言、关于页与 3D 功能。只用 `git HEAD` 无法复现这个对照。使用相同机器、依赖和语料，性能测试期间不要同时构建或运行其他浏览器测试。

```sh
# 可省略基线变量来测当前版本
GOODLOOP_BASELINE=/path/to/before/wiki pnpm size
GOODLOOP_BASELINE=/path/to/before/wiki pnpm bench

# 用两个终端分别启动当前构建和原始构建
pnpm serve --port 3000
pnpm serve --dir /path/to/before/preview/build --port 4782

# 在第三个终端交替测两个本机站点，使用内置 Chromium 时省略 PW_CHANNEL
PW_CHANNEL=chrome GOODLOOP_OLD_URL=http://127.0.0.1:4782 pnpm bench:web
```

[计算基准](./bench/core.mjs) 使用简体中文的 34 条记录，交替测量九轮并取中位数，先逐条核对 73 个查询的结果、顺序、文本和高亮完全一致。生产搜索代码已无任何 `minisearch` 导入，改为构建期预分词并排序差分编码的纯 TypeScript BM25 倒排索引（辅以最多 48 个高频精确预排序词、二分 `seekLine`、`Uint16Array` 钳位编辑距离与 `maxDist=1` 首尾鸽笼过滤）；`minisearch@7.2.0` 已从 `dependencies` 移至 `devDependencies`，仅保留供 `GOODLOOP_BASELINE` 对照基线运行 [计算基准](./bench/core.mjs)。按同口径 gzip 传输量计，打开简体中文搜索时增量下载从 **16,926 B**（`site-search` 3,656 B + 索引块 7,416 B + `minisearch` 5,854 B）变为 **16,504 B**（`site-search` 2,974 B + 索引块 13,530 B，净变化 **-422 B / -2.5%**，基本持平）。七语种纯 JSON 索引目录 gzip 总量由 43,248 B 增至 83,190 B（`zh-Hans` 12,604、`en` 11,011、`es` 11,393、`ja` 12,407、`ko` 11,744、`pt-BR` 11,395、`zh-Hant` 12,636 B；对应 webpack 分片 gzip 为 47,672 → 88,561 B）。因 `Preferences` 保持静态导入以保证离线 0ms 打开不崩溃，简体中文 `/start/first-task` 初始 JS/CSS 传输 gzip 为 240,710 → 243,113 B（+2.4 KB）。

[浏览器基准](./bench/web.mjs) 使用独立浏览器上下文，1280 × 800、减少动态，每组九次交替取中位数。每轮都核实出现了四条搜索结果。3D 就绪记录第一帧提交后的页面标记，搜索计时包括打开、输入和首个命中标记出现。限速为 85 毫秒延迟、每秒 1.5 MB 下载。另在锁版 CI Chromium（SwiftShader 软件渲染、`reducedMotion: 'no-preference'`、`1280×800`、3 轮取中位数）对比了动画 `rAF` 间隔与实时点击 `[data-time="1"]` 的响应延迟，在本地 Chrome 验证了单次 150 ms 主线程阻塞后立即恢复 16 ms 帧率（0 帧 > 55 ms），并用固定时钟减少动态截图逐像素对比视觉一致性（`about` 与 `first-task` 0 差异；首页三时段最大通道差 ≤ 5/255，差异 > 8 像素占比 0%；`reducedMotion` 挥手结束及动画中途切 `quiet` 均验证 0 残留阴影像素）。本机模拟结果不能推定线上用户分布。

[规模统计](./bench/size.mjs) 对新旧工作区采用相同扩展名和排除规则，纳入未跟踪的源码。表中的实现包含配置、样式、构建和校验脚本，验证包括测试、证明和基准。生成文件、依赖、锁文件、译文、文档及媒体不计入。行数和字节数必须对照着看：本轮实现源码行数减少（-17.0%）中包含更紧凑的排版、多变量合并声明与单行样式规则，因此**字节数（304,382 → 310,936 B，+2.2%）才是真实的结构体量标尺**。

### 2026 年 12 月 14 日的最终复测样本

| 指标 | 改造前（基线快照） | 改造后（当前） | 变化 |
| --- | ---: | ---: | ---: |
| 本地 Chrome 限速首次内容绘制 | 408.0 ms | 404.0 ms | -4.0 ms |
| 本地 Chrome 限速 3D 首帧就绪 | 1,462.0 ms | 1,119.7 ms | -342.3 ms（-23.4%） |
| 本地 Chrome 限速打开搜索到「子目录」命中 | 167.1 ms | 156.9 ms | -10.2 ms（-6.1%） |
| 本地 Chrome 本地 3D 首帧就绪 | 204.3 ms | 189.3 ms | -15.0 ms（-7.3%） |
| 本地 Chrome 本地打开搜索到「子目录」命中 | 36.8 ms | 21.0 ms | -42.9% |
| CI Chromium（SwiftShader）限速 3D 首帧就绪 | 2,531.1 ms | 1,944.4 ms | -586.7 ms（-23.2%） |
| CI Chromium（SwiftShader）本地 3D 首帧就绪 | 1,139.9 ms | 974.0 ms | -165.9 ms（-14.6%） |
| CI Chromium（SwiftShader）本地打开搜索命中 | 37.7 ms | 21.4 ms | -43.2% |
| CI SwiftShader 动画态 `rAF` 中位 / 最大间隔（fps） | 322 / 354 ms（4.65 fps） | 177 / 212 ms（9.64 fps） | 2.1× 帧率 |
| CI SwiftShader 动画期点击 `[data-time="1"]` 延迟 | 648.9 ms | 232.1 ms | 2.8× |
| 简体中文打开搜索增量传输（同口径 gzip） | 16,926 B（79,702 B 原始） | 16,504 B（78,033 B 原始） | -422 B（-2.5%） |
| 「子目录」首次计算（已加载数据） | 8,725.3 µs | 15.3 µs | 571.61× |
| 「子目录」首次计算含 JSON 解析 | 8,447.9 µs | 71.8 µs | 117.69× |
| 30 个混合查询冷启动计算含 JSON 解析 | 8,377.5 µs | 79.7 µs | 105.17× |
| 30 个混合查询热查询计算 | 37.14 µs | 6.99 µs | 5.32× |
| 重新挂载地形的 CPU 时间 | 4,857.8 µs | 47.9 µs | 101.39× |
| 重新挂载立体字标的 CPU 时间 | 7,529.6 µs | 9.9 µs | 760.09× |
| 站点静态校验（7 语种 `verify:site`） | — | 0.09 s | 并行校验 |
| 实现源码 | 63 文件，8,314 行，304,382 字节 | 74 文件，6,899 行，310,936 字节 | -17.0% 行，+2.2% 字节 |
| 验证源码（测试、证明、基准） | 8 文件，753 行，38,891 字节 | 26 文件，4,185 行，217,863 字节 | 82 测试 + 19 Z3 证明 + 24 浏览器用例 |
| 含全部验证源码总计 | 71 文件，9,067 行，343,273 字节 | 100 文件，11,084 行，528,799 字节 | +22.2% 行，+54.0% 字节 |

**结论**　四类引擎浏览器全套（锁版 CI Chromium 24/24 + 12 次试写检查、本地 Chrome 24/24、Firefox 24/24、WebKit 24/24）、82 项 Node 测试、19 项 Z3 `SAT → UNSAT` 证明与 7 语种构建校验全部通过；CI SwiftShader 动画响应显著改善，`recovery.spec.ts:26` 在 5.3 秒通过（视觉与基线逐像素一致，且审理发现的全部 P0/P1 回归均已关闭并锁定测试）。局部核心计算多项突破 100 倍（混合冷搜索 105×、单次冷搜索 118×–572×、地形重挂 101×、字标重挂 760×），但整站端到端加载受网络与浏览器绘制制约，未达到整站 100 倍（限速 3D 就绪提前约 342–587 ms），打开搜索的同口径 gzip 传输总量基本持平（-422 B）。代码规模方面，实现源码表面减少 1,415 行（-17.0%）主要包含更紧凑的排版与声明合并，真实字节数因内置纯 TypeScript 搜索引擎、3D 视口剔除与自适应节流、安全校验及故障兜底反而微增 6.6 KB（+2.2%），加上新增验证代码后总代码量上升 54.0%，**代码减半目标未达到**。地形和字标重挂数字不包含首次生成、下载、显卡上传或实际绘制。

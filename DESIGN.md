# Design System

姜中Pulse校园墙 2.0（jz-pulse2.0）视觉设计系统。当前视觉方向为 **方向 A「晨雾蓝紫 Periwinkle Pulse」**（用户已确认）：长春花蓝 `#4f5bff` 主色、鸢尾紫 `#6d52ff` 辅助、珊瑚 `#ff6b6b` 点缀（仅装饰/填充；珊瑚文字用 `#c93b4b`），浅色晨雾白底 `#f4f6ff`、深色墨蓝底 `#0a0e20`。设计令牌的唯一实现来源是 `web/static/css/tokens.css` 与 `web/static/css/themes.css`；本文与这两个文件保持一致，`scripts/frontend-check.mjs` 校验变量同步、主题完整性与对比度。

> 迭代记录：Batch A1（设计基础层）完成自托管字体、色板/主题、背景氛围、基础排版与文档/检查；页面布局与壳层组件（topbar / capsule / fab / cards 等）留待 Batch A2，前台页 C1、后台 C2。

## 1. 设计原则

1. **晨雾蓝紫（Periwinkle Pulse）**：主色 `#4f5bff`、hover `#3f4be6`、辅助 `#6d52ff`、珊瑚 `#ff6b6b` 仅装饰/填充；浅色雾白底配柔和蓝/紫/少量珊瑚光晕与极细网格，深色墨蓝底配靛蓝/紫光晕。
2. **保留品牌**：开屏紫蓝白插画、校园元素与 DINA-jz 标志继续保留；v2.5.0 起全站品牌徽标/关于页/README 统一改用去白底的新版 DINA 标志（`logo-dina.png`，圆角方形白底徽章承载），既有路由、功能与信息架构不变。
3. **一致性与无障碍优先**：浅色 / 深色 / auto / 5 套彩色预设全部满足 WCAG AA；`--clv-on-accent` 浅色为白字、深色为墨字，强调面文字一律使用该令牌，禁止硬编码。
4. **零构建、零新依赖**：原生 HTML/CSS/JS，Go `embed` 单二进制；不引入 SPA、CSS 预处理器、打包器或 npm 依赖；唯一新增静态资源为自托管 Space Grotesk（OFL 1.1，无外部字体 CDN）。
5. **契约稳定**：保留全部现有 `--clv-*` 兼容名称、`window.CLV`、`pg_*` 模板名、`/theme.css`、插件 `filter.theme.css` 与 DOM id/class（可新增）。
6. **同一颜色同一含义**：强调色用于品牌/主操作；珊瑚只作装饰/填充；状态色只表达成功、警告、危险、信息；次要文字统一使用 AA 达标的 `--clv-muted` / `--clv-text-2`。

## 2. 资源加载顺序与主题契约

### 2.1 前台（`layout.html`）

```text
tokens.css → themes.css → base.css → layout.css → components.css → pages.css
  → [head_end 插件槽] → liquid-glass.css → /theme.css → liquid-glass.js
```

| 文件 | 职责 |
|---|---|
| `css/tokens.css` | 默认（浅色）primitive、兼容接口与语义令牌（方向 A 色板、表面/文本/边框/珊瑚、状态色、氛围、间距、字号、圆角、阴影/发光、层级、动效、焦点、断点、触控、chip/star/guest 语义色） |
| `css/themes.css` | dark / auto 深色（墨蓝）、sakura / mint / ocean / violet / sunset 5 套浅色预设（各自 accent/中性/chip/star/氛围）与深色组件覆盖 |
| `css/base.css` | `@font-face`（Space Grotesk 自托管）、reset、排版基座（展示字体/选中/滚动条）、环境氛围层（`body::before/::after`）、site-bg、skip-link、guest 底色、强制焦点环、prefers-reduced-motion、状态占位（skeleton/toast/empty/error/reveal） |
| `css/layout.css` | 顶栏/搜索、公告、容器、胶囊导航、FAB、页脚、开屏、安全区 |
| `css/components.css` | 按钮/表单/卡片/话题/弹窗/扫描/头像/偏好/等级/投币/编辑媒体等通用组件 |
| `css/pages.css` | 详情、安装、聊天、关于、必吃榜、协议/帮助文档、登录与账号绑定 + 共享最终覆盖（触控下限/按压反馈） |
| `css/admin.css` | 仅后台：侧栏/顶栏/统计卡/表格/插件配置/商店/迁移/后台背景预览 |
| `/theme.css` | 动态输出；位于全部样式之后，默认回退/自定义主题/插件 `filter.theme.css` 拥有最终覆盖机会 |

- 所有 `<link>` 都带 `?v={{.assetVer}}`；`{{.head_end}}` 位于 `pages.css` 之后、`liquid-glass.css` 之前。
- 前台不再加载 `app.css`。`web/static/app.css` 是兼容入口（仅 `@import`），按 tokens → themes → base → layout → components → pages → admin 顺序引入，供仍直接引用 `/static/app.css` 的插件/旧页面使用。
- `liquid-glass.css` 保持在 `/theme.css` 之前，自定义主题仍可覆盖玻璃层。
- 共享的触控/按压最终覆盖位于 `pages.css` 末尾（前台与后台都加载它，且它晚于 components/layout）；仅后台的触控与抽屉规则位于 `admin.css` 末尾。
- 自托管字体：`base.css` 顶部 `@font-face` 声明 Space Grotesk（400–700 可变、latin 子集、`font-display: swap`）；`layout.html` 与 `admin_layout.html` 的 `<head>` 仅各新增一行 preload：`<link rel="preload" href="/static/fonts/space-grotesk-latin-var.woff2" as="font" type="font/woff2" crossorigin>`，不改其它 head 结构/脚本。

### 2.2 后台（`admin_layout.html`）

```text
tokens.css → themes.css → base.css → layout.css → components.css → pages.css → admin.css → [admin_head_end 插件槽]
```

- `<html lang="zh-CN" data-clv-theme="auto" data-clv-cz-mode="auto">`：后台跟随系统浅色/深色；`core/theme.js` 的 `syncThemeAttrs()` 会在加载后及系统主题变化时同步 `data-clv-cz-mode`。
- `viewport-fit=cover` 已加入后台，与前台一致；顶栏/主内容/侧栏使用 safe-area inset。
- 后台不加载 `/theme.css`；浅色保持原值，系统深色由 `themes.css` 的 auto 分支提供。
- 后台侧栏 `<1025px` 为抽屉（`transform: translateX(-100%)` + `visibility: hidden` + `pointer-events: none`；`.open` 显示），`≥1025px` 常驻并隐藏 `#side-toggle`；平板 641–1024 主内容保持全宽，不被侧栏挤压。
- 已移除把 `.card/.admin-top/.table-card/.stat` 与输入框固定为白底的 `!important` 覆盖；后台表头在 `admin.css` 中 `background: var(--clv-bg); color: var(--clv-text)`，浅色为 `#f4f6ff`，深色自动取 `#0a0e20`。
- 侧栏固定深色 `#1f2430`、文字 `#cfd4e0`（10.45:1），激活项使用品牌渐变 + `--clv-on-accent`（浅色白字 4.91+，深色墨字 6.33+），浅色/深色下都可读；`admin.css` 不在 Batch A1 边界，侧栏配色留待 C2。
- `admin_layout.html` head 同样新增 Space Grotesk preload（见 §2.1）。

### 2.3 主题输出契约（`ThemeCSS`）

- 后台“主题”设置非 `default` 时输出 `data/themes/<name>/style.css`；缺失或损坏时回退 `web/static/theme-default.css`。
- `theme-default.css` 是兼容接口的默认浅色快照（42 个 `--clv-*` 变量，值与 `tokens.css` 一致），供只加载 `app.css`（兼容入口）+ `/theme.css` 的插件独立页兜底。它使用零优先级 `:where(:root)`，后加载也不会覆盖 `tokens.css` 的默认值或 `themes.css` 的主题覆盖。
- `theme_bg` 设置的背景图以 `:root{--clv-bg-image:url(...)}` 形式前置；插件 `filter.theme.css` 在主题 CSS 之后追加。
- 选择器优先级：`html[data-clv-theme="dark"]` / `html[data-clv-theme="sakura"]` 等为 (0,1,1)，高于 `:root` 的 (0,1,0)。自定义主题的 `:root` 变量可覆盖浅色基线；在深色/auto 深色/彩色预设下需同时覆盖对应 `html[data-clv-theme="..."]` 或直接写组件选择器。

### 2.4 原 app.css 切分映射（Batch 2）

原 `web/static/app.css`（2671 行，Batch 1 后）由脚本按行号切成下列区段（每层内保持原顺序；切分脚本校验过“按行号重建 == 原文”与行覆盖无缺口/重叠）。之后 Batch 2 在各层内做对比度、移动优先、触控与可访问性修复。

| 层文件 | 原 app.css 行段（1-based，含端点） |
|---|---|
| `base.css` | 1–33, 2066–2068, 2118–2119, 2185–2194, 2272, 2337–2354 |
| `layout.css` | 34–88, 110–113, 122–133, 224–237, 644–697, 1390–1408, 2069–2077, 2112–2117, 2134–2137, 2150–2152, 2157–2184, 2212–2243, 2271, 2273–2283, 2291, 2298–2308, 2318, 2355–2372, 2404–2415, 2419–2422, 2433–2443, 2455–2469 |
| `components.css` | 89–109, 114–121, 134–223, 251–266, 270–333, 352–369, 429–436, 476–643, 948–1093, 1247–1261, 1277–1319, 1409–2065, 2103–2111, 2120–2133, 2138–2144, 2146–2149, 2153–2156, 2195–2211, 2244–2270, 2284–2290, 2292–2297, 2311, 2314, 2322–2336, 2373–2403, 2423–2432, 2486–2494 |
| `pages.css` | 238–250, 267–269, 370–389, 474–475, 698–947, 1094–1246, 1320–1389, 2078–2102, 2145, 2309–2310, 2312–2313, 2316–2317, 2319–2321, 2444–2454, 2470–2485, 2495–2671 |
| `admin.css` | 334–351, 390–428, 437–473, 1262–1276, 2315, 2416–2418 |

### 2.5 JS 模块化架构（Batch 4）

全部脚本继续采用原生 IIFE + `window.CLV` 命名空间，无构建、无依赖。`layout.html` 与 `admin_layout.html` 均通过 `defer` 脚本按依赖顺序加载，并在 `<body>` 写入 `data-page="{{.Page}}"`；模块通过 `CLV.registerInit(name, fn)` 注册，`main.js` 在 `DOMContentLoaded`（或已 ready 时立即）依次执行并设置 `CLV.__modularLoaded = true`。

```text
前台 layout：
  core/{utils,api,theme,motion}.js
  → ui/{toast,modal,actions,tip,capsule}.js
  → 条件页面模块（feed/post/compose/profile+settings/settings/food；pg_chat 加载 /static/chat.js）
  → pages/misc.js → main.js

后台 admin_layout：
  core/{utils,api,theme,motion}.js
  → ui/{toast,modal,actions}.js
  → pages/admin.js → main.js
```

条件页面映射：`pg_index → feed`、`pg_detail → post`、`pg_compose / pg_edit → compose`、`pg_profile → profile + settings`、`pg_settings → settings`、`pg_food / pg_food_new / pg_food_detail → food`、`pg_chat → /static/chat.js`（保留 URL）；其余页面仅 core / ui / misc。后台不加载 tip、capsule、misc 与 `app.js`。`/static/app.js` 保留为小于 5KB 的兼容入口：若 `CLV.__modularLoaded` 未设置，则按顺序动态加载全部模块与 `main.js`；否则直接 no-op，不再保留旧 99KB 业务逻辑。

| 模块 | 职责与导出 |
|---|---|
| `core/utils.js` | 合并 head 预初始化 `window.CLV`；`CLV.core` 提供 `el/qs/qsa/svgIcon/avatarEl/fingerprint/formatTime`；保留 `CLV.el`、`CLV.fingerprint`、`CLV.version`、`CLV.csrf`、`CLV.userID`、`CLV.coinBalance`、`CLV.tippedAuthors` 与 `CLV.hooks.{cardHtml,cardEl,afterRender}` 数组；提供 `CLV.registerInit` |
| `core/api.js` | `CLV.api(url, opts)`：统一注入 `X-CSRF-Token`、`X-Fingerprint`、`X-Requested-With`，不强制 `Content-Type`（支持 FormData/JSON）；返回 JSON 或 `{ok:false,status,msg}`，302→HTML/401/403 返回登录失效提示 |
| `core/theme.js` | `CLV.theme.syncThemeAttrs()`；监听 `prefers-color-scheme: dark` 的 `change`（含旧 `addListener` 回退），同步 `data-clv-cz-mode`；prefs apply 后再次调用 |
| `core/motion.js` | `CLV.motion.ok()` 实时 reduced-motion、`onChange(fn)`、`reveal()`（IntersectionObserver 渐进显示；reduce 或无 IO 直接显示）；模板 `<noscript>` 保证无 JS 时 `.reveal` 可见 |
| `ui/toast.js` | `CLV.toast` 替换 `alert()`：`.toast-region`（`role=status`、`aria-live=polite`）、最多 3 条可见、队列、4.2 秒自动消失、点击关闭；保留 `CLV.toast` 全局 |
| `ui/modal.js` | `CLV.modal.{open,close,bind,lockScroll,unlockScroll,trapFocus,restoreFocus}`：Tab 焦点陷阱、Esc（可被 `canClose` 阻止）、关闭后焦点恢复、背景 inert、引用计数滚动锁（默认 `body.modal-open`，投币 `body.tip-open`）；兼容各弹层 `hidden` 开关 |
| `ui/actions.js` | 全局事件委托：`.like-btn` / `.report-btn` / `.fav-btn` / `#follow-btn` 与 `form[data-confirm]` 提交拦截；前台与后台所有页面均加载 |
| `ui/tip.js` | 投币弹层（1/2 枚、上滑/点击、砖块闪电、余额与防重复 busy）；复用 `CLV.modal`（`tip-open`、busy 禁止关闭）与 `CLV.motion`（reduce 跳过动画但仍结算并关闭）；全局 `[data-tip]` 入口 |
| `ui/capsule.js` | 胶囊导航滑块、跨页滑动；reduce 时不做动画、点击立即导航（不等待 300ms） |
| `pages/feed.js` | 瀑布流、无限滚动、`__clvFeedPrefetch`、卡片 DOM 与 `CLV.hooks`（`cardHtml` 包装 `.clv-plugin-card-extra`、`cardEl`、`afterRender`）、话题栏 |
| `pages/post.js` | 评论提交、回复定位、加载更早评论（loading/aria-busy/失败恢复） |
| `pages/compose.js` | 媒体拖拽/预览、验证码弹窗与键盘刷新、管理员身份验证、XHR 上传进度、AI 预审动画 |
| `pages/profile.js` | 名片编辑（含封面与样式 `aria-pressed`）、头像 Canvas 裁剪、绑定邮箱验证码 |
| `pages/settings.js` | 偏好设置（主题/列数/字号/通知/语言/背景）；点击同步 `aria-pressed` 并调用 `CLV.theme.syncThemeAttrs()` |
| `pages/food.js` | 必吃榜图片预览、验证码键盘刷新、星级评分累计填充与 `aria-pressed` |
| `pages/admin.js` | 后台：AI 巡查、数据迁移、抽屉侧栏（`aria-expanded`/Esc/外点/焦点/≤1024 桌面判定）、self-update（原内联迁移）、捐赠弹层 |
| `pages/misc.js` | 开屏（reduce 立即结束）、公告、App 推荐、安装向导、注册验证码、PWA/浏览器通知轮询；`window.dismissNotice` |
| `main.js` | 注册 init 调度、ready 分支、`CLV.__modularLoaded` / `__initDone` |
| `chat.js` | 原地重构：复用 `CLV.api` / `CLV.core` / `CLV.motion`，保留全部聊天 DOM、文本/图片发送、增量轮询与加载更早（“加载中…”、`aria-busy`、失败恢复） |

原 `app.js` 的 21 个 init 全部保留归属：`initSplash/initAppRecommend/initNotice/initSendCode/initInstall/initPWA → misc`，`initTip → tip`，`initMasonry/initTopicBar → feed`，`initCommentForm → post`，`initCompose → compose`，`initBindEmail/initAvatarEditor/initCardEditor → profile`，`initPrefs → settings`，`initFoodImagePreview/initFoodCaptcha/initFoodRating → food`，`initPatrol/initAdmin/initMigrate → admin`。新增 `initTheme`、`initMotion`、`initActions`、`initCapsule`、`initSelfUpdate`。

契约保持：`window.CLV` 的 `api`、`el`、`toast`、`fingerprint`、`hooks`、`version`、`csrf`、`userID`、`coinBalance`、`tippedAuthors` 字段与 `CLV.api` 返回语义不变；`window.dismissNotice`、`window.openDonate`、`window.closeDonate` 保留；所有现有 DOM id/class/data-*、表单字段、接口 URL、文案与业务逻辑不变；`data-confirm` 由全局 `ui/actions.js` 覆盖所有页面。插件 hooks 语义完全保持：`cardHtml` 以 `('', post)` 调用并把返回 HTML 放入 `.clv-plugin-card-extra`，`cardEl` 与 `afterRender` 以 `(cardEl, post)` 顺序调用并各自 try/catch。

## 3. 颜色令牌

> 方向 A 锚点（WCAG 已核验）：浅色 accent `#4f5bff` / accent-hover `#3f4be6` / accent-2 `#6d52ff` / accent-text `#3641c9` / on-accent `#ffffff`（白字/主色 4.91:1）；深色 accent `#7c8aff` / accent-2 `#a18cff` / accent-text `#b6c0ff` / on-accent `#0a0e20`（墨字/主色 6.33:1）。珊瑚 `#ff6b6b` 仅装饰/填充，珊瑚文字用 `#c93b4b`（对白 4.99:1）。

### 3.1 Primitive 色板（浅色参考值，不直接被主题覆盖）

| Token | 值 | 说明 |
|---|---|---|
| `--clv-palette-periwinkle` | `#4f5bff` | 品牌主色（长春花蓝） |
| `--clv-palette-periwinkle-hover` | `#3f4be6` | 主色 hover/按下 |
| `--clv-palette-periwinkle-strong` | `#3641c9` | 浅色 AA 链接/强调文本 |
| `--clv-palette-periwinkle-soft` | `#e8ebff` | 激活 chip 浅底 |
| `--clv-palette-iris` | `#6d52ff` | 品牌辅助色（鸢尾紫） |
| `--clv-palette-coral` | `#ff6b6b` | 珊瑚（仅装饰/填充） |
| `--clv-palette-coral-strong` | `#c93b4b` | 珊瑚文字/强调（AA） |
| `--clv-palette-coral-soft` | `#fff2f2` | 珊瑚浅底（coral-text 对之 4.57:1） |
| `--clv-palette-white` | `#ffffff` | 卡片白 |
| `--clv-palette-mist-25` | `#fafbff` | 抬升表面（card-2） |
| `--clv-palette-mist-50` | `#f4f6ff` | 页面浅底（晨雾白） |
| `--clv-palette-mist-100` | `#edf1ff` | 次背景（surface-alt） |
| `--clv-palette-mist-200` | `#e2e6f5` | 边框 |
| `--clv-palette-mist-300` | `#cfd6ef` | 强边框/滚动条滑块 |
| `--clv-palette-slate-300` | `#8a90a8` | 未选评分星（对白 3.16:1，仅 UI 图形） |
| `--clv-palette-slate-500` | `#5a6180` | AA 次要文字（对白 6.08:1） |
| `--clv-palette-slate-600` | `#3f4665` | 次级正文（对白 9.23:1） |
| `--clv-palette-ink` | `#11152f` | 主文字（对白 17.92:1） |
| `--clv-palette-amber-600` | `#c26a00` | 已选评分星（对白 3.92:1） |
| `--clv-palette-green-600` | `#1f8a56` | 成功（图形/边框） |
| `--clv-palette-green-700` | `#146c43` | 成功 AA 文本 |
| `--clv-palette-green-50` | `#e6f6ee` | 成功浅底 |
| `--clv-palette-amber-700` | `#b45309` | 警告 AA 文本 |
| `--clv-palette-amber-50` | `#fdf3e3` | 警告浅底 |
| `--clv-palette-red-600` | `#c0354a` | 危险 AA 文本 |
| `--clv-palette-red-50` | `#fdeef1` | 危险浅底 |
| `--clv-palette-blue-600` | `#2563eb` | 信息（图形） |
| `--clv-palette-blue-700` | `#1d5fa8` | 信息 AA 文本 |
| `--clv-palette-blue-50` | `#e8f2fd` | 信息浅底 |

旧 primitive 名称保留为别名（数值已迁移到方向 A，避免外部引用失效；不直接驱动主题）：

| 旧名称 | 指向新 primitive |
|---|---|
| `--clv-palette-brand-pink` | `var(--clv-palette-periwinkle)` |
| `--clv-palette-brand-pink-strong` | `var(--clv-palette-periwinkle-strong)` |
| `--clv-palette-brand-violet` | `var(--clv-palette-iris)` |
| `--clv-palette-neutral-50` | `var(--clv-palette-mist-50)` |
| `--clv-palette-neutral-100` | `var(--clv-palette-mist-200)` |
| `--clv-palette-neutral-300` | `var(--clv-palette-mist-300)` |
| `--clv-palette-neutral-500` | `var(--clv-palette-slate-300)` |
| `--clv-palette-neutral-600` | `var(--clv-palette-slate-500)` |
| `--clv-palette-neutral-700` | `var(--clv-palette-slate-600)` |
| `--clv-palette-neutral-900` | `var(--clv-palette-ink)` |
| `--clv-palette-red-500` | `#d84a5f` |

### 3.2 兼容接口与语义别名（浅色默认）

| Token | 浅色值 | 用途 |
|---|---|---|
| `--clv-accent` | `#4f5bff` | 品牌主色（长春花蓝） |
| `--clv-accent-hover` | `#3f4be6` | 主色 hover/按下（白字 6.25:1） |
| `--clv-accent-2` | `#6d52ff` | 渐变辅助色（鸢尾紫，白字 4.88:1） |
| `--clv-accent-soft` | `rgba(79, 91, 255, .12)` | 强调浅底 |
| `--clv-accent-soft-strong` | `rgba(79, 91, 255, .2)` | 强调浅底加强（选中/按下） |
| `--clv-bg` | `#f4f6ff` | 页面背景（晨雾白） |
| `--clv-bg-alt` | `#edf1ff` | 次背景（surface-alt） |
| `--clv-bg-image` | `none` | 背景图（后台/主题覆盖） |
| `--clv-card` | `#ffffff` | 卡片/浮层表面 |
| `--clv-card-2` | `#fafbff` | 抬升/次卡片表面 |
| `--clv-text` | `#11152f` | 主文字 |
| `--clv-text-2` | `#3f4665` | 次级正文 |
| `--clv-muted` | `#5a6180` | 次要文字（AA：对白 6.08 / 对 bg 5.63） |
| `--clv-border` | `#e2e6f5` | 边框/分隔线 |
| `--clv-border-strong` | `#cfd6ef` | 强边框/滚动条滑块 |
| `--clv-border-subtle` | `#edeffa` | 弱分隔线 |
| `--clv-line` | `#dfe4f5` | 旧版兜底：搜索/投票边框 |
| `--clv-soft` | `#eef1fb` | 旧版兜底：私信/楼中楼浅底 |
| `--clv-font` | `"Space Grotesk", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", "Noto Sans CJK SC", sans-serif` | 全局字体栈（Space Grotesk 首位 + 中文系统栈） |
| `--clv-font-display` | `"Space Grotesk", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", "Noto Sans CJK SC", sans-serif` | 品牌/标题/数字展示字体栈 |
| `--clv-accent-text` | `#3641c9` | 强调色文字/链接/焦点环（对白 7.62 / 对 bg 7.06） |
| `--clv-on-accent` | `#ffffff` | 强调面上的文字/图标（白字/主色 4.91；深色墨字/主色 6.33） |
| `--clv-warn-text` | `#b45309` | 警告 AA 文本色 |
| `--clv-danger-text` | `#c0354a` | 危险 AA 文本色 |
| `--clv-guest-bg` | `#ffffff` | 访客页底色（浅色纯白；深色 `var(--clv-bg)`） |
| `--clv-coral` | `#ff6b6b` | 珊瑚装饰/填充（浅底文字禁用） |
| `--clv-coral-text` | `#c93b4b` | 珊瑚文字（对白 4.99；对 coral-soft 4.57） |
| `--clv-coral-soft` | `#fff2f2` | 珊瑚浅底（深色 `rgba(255,142,142,.14)`） |
| `--clv-chip-bg` | `#eef1fb` | 话题 chip 底（深色 `#1a2142`） |
| `--clv-chip-color` | `#1c2240` | 话题 chip 字（对 chip-bg 13.76；深色 `#e9edff`） |
| `--clv-chip-hover-bg` | `#e4e9f8` | 话题 chip hover 底（深色 `#232b52`；仅 hover-capable 生效） |
| `--clv-chip-border` | `transparent` | 话题 chip 边框（深色 `transparent`） |
| `--clv-chip-active-bg` | `#e8ebff` | 激活 chip 底（深色 `#1e2650`） |
| `--clv-chip-active-color` | `var(--clv-accent-text)` | 激活 chip 字（对 active-bg 6.44；深色 `#b6c0ff` 8.27） |
| `--clv-chip-active-border` | `#4f5bff` | 激活 chip 边框（深色 `#7c8aff`） |
| `--clv-chip-toggle-color` | `#5a6180` | 展开按钮字（对白 6.08 / 对 chip-bg 5.38；深色 `#98a2c7` 6.95） |
| `--clv-chip-toggle-hover-color` | `#1c2240` | 展开按钮 hover 字（深色 `#e9edff`） |
| `--clv-star-empty` | `#8a90a8` | 未选/底星（UI 图形 3.16:1；深色 `#7a83a8` 4.70:1） |
| `--clv-star-active` | `#c26a00` | 已选星（UI 图形 3.92:1；深色 `#f6b24a` 9.50:1） |
| `--clv-surface` | `var(--clv-card)` | 语义表面 |
| `--clv-surface-alt` | `var(--clv-bg-alt)` | 语义次表面 |
| `--clv-surface-raised` | `var(--clv-card-2)` | 语义抬升表面 |
| `--clv-surface-sunken` | `var(--clv-bg)` | 语义下沉表面（页面底） |
| `--clv-surface-overlay` | `var(--clv-card)` | 语义浮层表面 |
| `--clv-text-primary` | `var(--clv-text)` | 语义主文字 |
| `--clv-text-secondary` | `var(--clv-text-2)` | 语义次文字 |
| `--clv-text-muted` | `var(--clv-muted)` | 语义弱文字 |
| `--clv-text-link` | `var(--clv-accent-text)` | 语义链接文字 |
| `--clv-text-inverse` | `var(--clv-bg)` | 反色文字（toast 等） |
| `--clv-border-default` | `var(--clv-border)` | 语义默认边框 |
| `--clv-border-focus` | `var(--clv-accent)` | 语义焦点边框/强调边 |
| `--clv-gradient-accent` | `linear-gradient(135deg, var(--clv-accent), var(--clv-accent-2))` | 品牌渐变 |

### 3.3 状态色（AA 文本色）

| 语义 | 状态色 | 柔和底 | AA 文本色 | 浅色对比度（白 / 柔和底） |
|---|---|---|---|---|
| success | `--clv-success: #1f8a56` | `--clv-success-soft: #e6f6ee` | `--clv-success-text: #146c43` | 6.45:1 / 5.77:1 |
| warning | `--clv-warning: #d97706` | `--clv-warning-soft: #fdf3e3` | `--clv-warn-text: #b45309` | 5.02:1 / 4.57:1 |
| danger | `--clv-danger: #d84a5f` | `--clv-danger-soft: #fdeef1` | `--clv-danger-text: #c0354a` | 5.46:1 / 4.85:1 |
| info | `--clv-info: #2563eb` | `--clv-info-soft: #e8f2fd` | `--clv-info-text: #1d5fa8` | 6.45:1 / 5.70:1 |

深色 / auto 深色下状态文本改为浅色：success `#6ee7a8`、warning/warn-text `#f6b24a`、danger/danger-text `#ff9aa8`、info `#7dd3fc`，柔和底为对应 14% 透明色（压在 `#121830` 上分别 8.32 / 7.26 / 6.73 / 7.73:1）。

### 3.4 对比度基线与规则（WCAG 2.1 AA）

| 组合 | 对比度 | 判定 |
|---|---|---|
| 浅色 text `#11152f` / card `#ffffff`；/ bg `#f4f6ff` | 17.92 / 16.61:1 | AAA |
| 浅色 text-2 `#3f4665` / card；/ bg | 9.23 / 8.56:1 | AAA |
| 浅色 muted `#5a6180` / card；/ bg；/ surface-alt `#edf1ff` | 6.08 / 5.63 / 5.39:1 | AA |
| 浅色 accent-text `#3641c9` / card；/ bg；/ surface-alt | 7.62 / 7.06 / 6.76:1 | AAA/AA |
| 浅色 on-accent `#ffffff` / accent `#4f5bff`；/ accent-hover `#3f4be6`；/ accent-2 `#6d52ff` | 4.91 / 6.25 / 4.88:1 | AA |
| 浅色 coral-text `#c93b4b` / card；/ coral-soft `#fff2f2` | 4.99 / 4.57:1 | AA |
| 浅色 star-empty `#8a90a8` / card；star-active `#c26a00` / card | 3.16 / 3.92:1 | UI 图形 ≥3 |
| 浅色 chip 字 `#1c2240` / chip-bg `#eef1fb`；激活 `#3641c9` / `#e8ebff`；toggle `#5a6180` / card；/ chip-bg | 13.76 / 6.44 / 6.08 / 5.38:1 | AA |
| 浅色 success / warn / danger / info 文本 / 各自柔和底 | 5.77 / 4.57 / 4.85 / 5.70:1 | AA |
| 深色 text `#e9edff` / card `#121830`；/ bg `#0a0e20` | 15.03 / 16.44:1 | AAA |
| 深色 text-2 `#c3caea` / card；/ surface-alt `#0f1530` | 10.81 / 11.07:1 | AAA |
| 深色 muted `#98a2c7` / card；/ bg；/ surface-alt | 6.95 / 7.59 / 7.12:1 | AA |
| 深色 accent-text `#b6c0ff` / card；/ bg；/ surface-alt | 9.99 / 10.92 / 10.23:1 | AAA |
| 深色 on-accent `#0a0e20` / accent `#7c8aff`；/ accent-hover `#93a0ff`；/ accent-2 `#a18cff` | 6.33 / 7.95 / 7.03:1 | AA+ |
| 深色 coral-text `#ffa0a0` / card；/ coral-soft 合成 | 9.00 / 7.10:1 | AAA |
| 深色 star-empty `#7a83a8` / card；star-active `#f6b24a` / card | 4.70 / 9.50:1 | UI 图形 ≥3 |
| 深色 chip 字 `#e9edff` / `#1a2142`；激活 `#b6c0ff` / `#1e2650`；toggle `#98a2c7` / card；/ chip-bg | 13.45 / 8.27 / 6.95 / 6.21:1 | AA |
| 深色状态文本 success / warning / danger / info 对各自柔和底（压 `#121830`） | 8.32 / 7.26 / 6.73 / 7.73:1 | AA |
| 5 预设 on-accent `#ffffff` / accent、/ accent-2 | 4.98–5.26 / 5.14–6.29:1 | AA |
| 5 预设 accent-text / card；/ bg | 5.98–7.68 / 5.61–7.08:1 | AA |
| 5 预设 muted / card；/ bg；/ surface-alt | 5.80–6.91 / 5.51–6.43 / 5.20–6.03:1 | AA |
| 5 预设 chip-active-color / chip-active-bg | 4.89–6.18:1 | AA |
| 5 预设 chip 字 / chip-bg；toggle / card；/ chip-bg | 14.76–15.15 / 5.80–6.91 / 5.28–6.06:1 | AA |
| 5 预设 star-empty / star-active 对 card | 3.16 / 3.92:1 | UI 图形 ≥3 |
| 焦点环 浅 `#3641c9` / card；深 `#b6c0ff` / card | 7.62 / 9.99:1 | AA+ |
| 旧默认 `#ff7ba9` / `#8f7bff` / `#b83a63` / `#141821` / `#8a8f9c` | 不再作为默认令牌 | 已弃用 |

规则：
- 正文/placeholder ≥4.5:1；大号文字（≥24px 常规或 ≥18.66px 粗体）≥3:1；UI 图形/控件边界 ≥3:1。
- 强调面（periwinkle→iris 渐变）上的文字与图标一律 `--clv-on-accent`：浅色白字（对 accent 4.91 / accent-hover 6.25 / accent-2 4.88），深色墨字（对 accent 6.33 / accent-hover 7.95 / accent-2 7.03）；禁止硬编码白色或墨色。
- `--clv-coral #ff6b6b` 仅作装饰/填充，禁止作浅底文字（白字对珊瑚仅 2.78:1）；珊瑚文字使用 `--clv-coral-text #c93b4b`（对白 4.99、对 coral-soft 4.57；深色 `#ffa0a0`）。
- `--clv-muted` 浅色 `#5a6180` / 深色 `#98a2c7`；旧 `#8a8f9c`（对白 3.24:1）禁止作文字。
- 旧粉紫默认值（`#ff7ba9` / `#8f7bff` / `#b83a63` / `#141821` / `#f6f7fb` / `#23262f` / `#5f6674` / `#8a8f9c`）不再作为默认主色/中性色/星色；仅在品牌插画、开屏（插画内校徽）、DINA-jz 标志等既有品牌资产与历史说明中保留。
- 话题 chip / 评分星由 `--clv-chip-*` / `--clv-star-*` 变量驱动，深色/auto 与 5 套预设在 themes.css 中覆盖；组件规则只引用变量。
- 新增强制焦点环：`:is(a, button, input, select, textarea, summary, [tabindex]):focus-visible { outline: var(--clv-focus-ring-width) solid var(--clv-focus-ring-color) !important; outline-offset: var(--clv-focus-ring-offset) !important; }`；焦点色 `--clv-accent-text`（浅 `#3641c9` 对白 7.62:1，深 `#b6c0ff` 对卡片 9.99:1）。
- 现存品牌光晕（`.fab`、`.chat-send`、`.capsule-indicator` 的粉紫投影）本批不改，留待 A2/C1 统一升级；新增语义发光令牌 `--clv-glow-*`（见 §8）。
- 状态不能只靠颜色表达：配合文案、图标或形状；错误文本使用 AA 状态文本色。

### 3.5 方向 A 新增语义令牌（Batch A1）

| Token | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--clv-bg-alt` | `#edf1ff` | `#0f1530` | 次背景（surface-alt） |
| `--clv-card-2` | `#fafbff` | `#191f3d` | 抬升表面 |
| `--clv-accent-hover` | `#3f4be6` | `#93a0ff` | 主色 hover/按下 |
| `--clv-accent-soft-strong` | `rgba(79, 91, 255, .2)` | `rgba(124, 138, 255, .26)` | 强调浅底加强 |
| `--clv-border-strong` | `#cfd6ef` | `#343d68` | 强边框/滚动条滑块 |
| `--clv-border-subtle` | `#edeffa` | `#1b2244` | 弱分隔线 |
| `--clv-coral` | `#ff6b6b` | `#ff8e8e` | 珊瑚装饰/填充 |
| `--clv-coral-text` | `#c93b4b` | `#ffa0a0` | 珊瑚文字（AA） |
| `--clv-coral-soft` | `#fff2f2` | `rgba(255, 142, 142, .14)` | 珊瑚浅底 |
| `--clv-atmos-glow-1` | `rgba(79, 91, 255, .2)` | `rgba(79, 91, 255, .24)` | 氛围主光晕（左上） |
| `--clv-atmos-glow-2` | `rgba(109, 82, 255, .16)` | `rgba(124, 138, 255, .16)` | 氛围辅助光晕（右上） |
| `--clv-atmos-glow-3` | `rgba(255, 107, 107, .08)` | `rgba(161, 140, 255, .12)` | 氛围点缀光晕（右下） |
| `--clv-atmos-grid` | `rgba(79, 91, 255, .05)` | `rgba(182, 192, 255, .055)` | 极细网格线 |
| `--clv-atmos-grid-size` | `44px` | 继承 `44px` | 网格单元尺寸 |

> 阴影/发光令牌见 §8，圆角令牌见 §7，环境氛围动效令牌见 §11；5 套预设各自覆盖 `--clv-atmos-glow-1/2/3` 与 `--clv-atmos-grid` 以匹配自身 accent。

## 4. 主题

### 4.1 主题值与覆盖

可选主题保持 7 个值（默认浅色、dark、sakura、mint、ocean、violet、sunset；另 `auto` 跟随系统）：

| 主题 | `data-clv-theme` | accent | accent-2 | bg | card | text | muted | border | shadow |
|---|---|---|---|---|---|---|---|---|---|
| 浅色（默认） | `light` / 缺省 | `#4f5bff` | `#6d52ff` | `#f4f6ff` | `#ffffff` | `#11152f` | `#5a6180` | `#e2e6f5` | `0 2px 14px rgba(24,34,100,.07)` |
| 深色 | `dark` | `#7c8aff` | `#a18cff` | `#0a0e20` | `#121830` | `#e9edff` | `#98a2c7` | `#242c52` | `0 2px 16px rgba(0,0,0,.45)` |
| 跟随系统 | `auto` | 系统浅色→浅色；系统深色→深色（与 dark 变量逐项一致） | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 |
| 樱花 | `sakura` | `#c9356b` | `#8b3fd9` | `#fff5f8` | `#ffffff` | `#211728` | `#6b5667` | `#f3dce6` | `0 2px 14px rgba(120,40,80,.08)` |
| 薄荷 | `mint` | `#0b7a67` | `#1f6fbf` | `#f2fbf8` | `#ffffff` | `#10231f` | `#4f6b64` | `#d6eee7` | `0 2px 14px rgba(20,90,75,.08)` |
| 海洋 | `ocean` | `#2563eb` | `#4f46e5` | `#f1f6ff` | `#ffffff` | `#0f1d33` | `#4e617e` | `#d8e4f7` | `0 2px 14px rgba(40,80,140,.08)` |
| 紫罗兰 | `violet` | `#6d4aff` | `#8b3fd9` | `#f7f3ff` | `#ffffff` | `#1a1430` | `#5e547d` | `#e5dbf7` | `0 2px 14px rgba(90,70,140,.08)` |
| 暖阳 | `sunset` | `#c4451f` | `#b82f68` | `#fff6f0` | `#ffffff` | `#2a1a12` | `#6f5546` | `#f7dcc9` | `0 2px 14px rgba(140,90,60,.08)` |

5 套预设的完整浅色皮肤（与中性色/表面协调；全部 AA）：

| 预设 | accent-hover | accent-text | on-accent | bg-alt | card-2 | border-strong | text-2 | chip-bg | chip-active-bg |
|---|---|---|---|---|---|---|---|---|---|
| `sakura` | `#b02a5b` | `#b4235a` | `#ffffff` | `#ffecf2` | `#fffafc` | `#e8c4d3` | `#4a3a4e` | `#f6edf1` | `#fbe3ec` |
| `mint` | `#086354` | `#0a6b5a` | `#ffffff` | `#e6f6f1` | `#f8fdfb` | `#b9e0d5` | `#35504a` | `#eaf7f3` | `#d8f2ea` |
| `ocean` | `#1d4fd7` | `#1d4fa8` | `#ffffff` | `#e6eeff` | `#f8faff` | `#bccfef` | `#364a66` | `#eaf0fb` | `#dce7ff` |
| `violet` | `#5a36e8` | `#5a36d6` | `#ffffff` | `#eee8ff` | `#fbf9ff` | `#d2c2ef` | `#453b63` | `#f0ebfb` | `#e6dcff` |
| `sunset` | `#a83616` | `#b23a18` | `#ffffff` | `#ffede2` | `#fffbf8` | `#efc4a8` | `#5a3c2c` | `#faefe7` | `#ffe3d2` |

- 5 套预设保留名称与选项，重构为与新中性色/表面协调的浅色皮肤：各自定义 accent / accent-hover / accent-2 / accent-soft / accent-soft-strong / accent-text / on-accent、bg / bg-alt / card / card-2、border / border-strong / border-subtle / line / soft、text / text-2 / muted、chip 全套、star。浅亮 accent 通过加深 accent 保证白字 on-accent AA（4.98–5.26）；旧亮色主色（`#ff6fa5` / `#9b7bff` / `#2fbf9b` / `#4a9df8` / `#ff8a5b`）不再使用。
- 所有预设的 `--clv-on-accent: #ffffff`、`--clv-chip-active-color: var(--clv-accent-text)`、`--clv-chip-active-border: var(--clv-accent)`、`--clv-chip-toggle-color: var(--clv-muted)`、`--clv-chip-toggle-hover-color: var(--clv-text)`；`--clv-chip-color` 为各自 text，`--clv-chip-hover-bg` 为对应 chip-bg 的加深色。
- 预设的 `--clv-star-empty: #8a90a8`（对白 3.16:1）、`--clv-star-active: #c26a00`（对白 3.92:1）；`--clv-muted` 不再统一为单一值，各自保证对 card / bg / surface-alt ≥5.20:1；chip 字 / chip-bg 14.76–15.15:1；激活 chip 4.89–6.18:1。
- 每个预设覆盖 `--clv-atmos-glow-1/2/3` 与 `--clv-atmos-grid`，使氛围光晕跟随该皮肤 accent；阴影也按主题微调。
- 深色与 auto 深色（`themes.css` 的 `html[data-clv-theme="dark"]` 与 `@media (prefers-color-scheme: dark)` 下的 `html[data-clv-theme="auto"]` 两块逐项一致）：
  - 表面：`--clv-bg #0a0e20`、`--clv-bg-alt #0f1530`、`--clv-card #121830`、`--clv-card-2 #191f3d`、`--clv-border #242c52`、`--clv-border-strong #343d68`、`--clv-border-subtle #1b2244`、`--clv-line: var(--clv-border)`、`--clv-soft: rgba(255,255,255,.06)`。
  - 文本：`--clv-text #e9edff`、`--clv-text-2 #c3caea`、`--clv-muted #98a2c7`。
  - 强调：`--clv-accent #7c8aff`、`--clv-accent-hover #93a0ff`、`--clv-accent-2 #a18cff`、`--clv-accent-soft rgba(124,138,255,.18)`、`--clv-accent-soft-strong rgba(124,138,255,.26)`、`--clv-accent-text #b6c0ff`、`--clv-on-accent #0a0e20`（墨字/主色 6.33:1）。
  - 珊瑚：`--clv-coral #ff8e8e`、`--clv-coral-text #ffa0a0`、`--clv-coral-soft rgba(255,142,142,.14)`。
  - chip/star：`--clv-chip-bg #1a2142`、`--clv-chip-color #e9edff`、`--clv-chip-hover-bg #232b52`、`--clv-chip-active-bg #1e2650`、`--clv-chip-active-color #b6c0ff`、`--clv-chip-active-border #7c8aff`、`--clv-chip-toggle-color #98a2c7`、`--clv-chip-toggle-hover-color #e9edff`、`--clv-star-empty #7a83a8`、`--clv-star-active #f6b24a`。
  - 状态：success `#6ee7a8` / warning `#f6b24a` / danger `#ff9aa8` / info `#7dd3fc`，柔和底为对应 14% 透明色；`--clv-warn-text #f6b24a`、`--clv-danger-text #ff9aa8`。
  - 阴影/遮罩：深色全部改用中性黑阴影（避免深底彩色阴影/光晕）：`--clv-shadow 0 2px 16px rgba(0,0,0,.45)`、`--clv-shadow-xs 0 1px 6px rgba(0,0,0,.4)`、`--clv-shadow-md 0 10px 28px rgba(0,0,0,.42)`、`--clv-shadow-lg 0 20px 50px rgba(0,0,0,.52)`、`--clv-shadow-xl 0 28px 70px rgba(0,0,0,.58)`、`--clv-shadow-card/float/pop` 亦为黑；overlay 提升为 `rgba(2,4,14,.62–.78)`；新增 `--clv-overlay-soft: rgba(2,4,14,.34)`。
  - 氛围：`--clv-atmos-glow-1 rgba(79,91,255,.24)`、`-2 rgba(124,138,255,.16)`、`-3 rgba(161,140,255,.12)`、`--clv-atmos-grid rgba(182,192,255,.055)`。
- `--clv-guest-bg`：浅色 `#ffffff`；深色/auto 深色 `var(--clv-bg)`（访客页不再白底）。
- 深色与预设均设置 `--clv-bg-image: none`；存在 `body.has-site-bg` 时仍按 `components.css` 强制显示背景层，本批新增的 `body::before/::after` 氛围层在有自定义背景时隐藏。
- 深色下帮助文档 `.help-paper` 仍使用卡片 94% 底 + 低白高光；`.help-back/.help-tag` 提高底不透明度；浅色不变。
- 旧粉紫/旧深色默认值（`#ff7ba9` / `#8f7bff` / `#0f141b` / `#1a212c` / `#2b3542` / `#ffa9c9` 等）不再出现在 tokens/themes/theme-default 中。

### 4.2 深色 / auto / 后台规则

- `themes.css` 的 `html[data-clv-theme="dark"]` 与 `@media (prefers-color-scheme: dark)` 中的 `html[data-clv-theme="auto"]` 变量块保持一致，改一处必须同步另一处；frontend-check 逐项比对。
- `color-scheme`：浅色 `light`，深色/auto 深色 `dark`，确保表单控件与滚动条跟随。
- 前台 `layout.html` 由服务端输出 `data-clv-theme="{{.prefs.Theme}}"`；未登录访客固定浅色（`handlers.go`）。`data-clv-cz-mode` 由模板与 `core/theme.js syncThemeAttrs()` 同步给玻璃插件，偏好设置 apply 后也会立即同步。
- 后台 `admin_layout.html` 使用 `data-clv-theme="auto"`。浅色系统下所有令牌取 `tokens.css` 默认值；深色系统下命中 `auto` 深色块。后台不加载 `/theme.css`，也不读取用户主题偏好。
- 后台不得再出现固定浅色的高优先级 `!important` 覆盖；新增后台样式必须使用令牌，若需保留浅色精确值（如 `--clv-bg` 表头），用变量而不是字面量。

## 5. 字体与排版

### 5.1 自托管 Space Grotesk（Batch A1）

| 项 | 值 |
|---|---|
| 字体文件 | `web/static/fonts/space-grotesk-latin-var.woff2`（22,288 bytes；文件头 `wOF2`；可变字重 400–700；latin 子集；SHA-256 `0640890476fc1198ab4de571fb658de443c4d85b66466ec09534a8737ab1ce9d`） |
| 来源 | Google Fonts CSS v22 的 latin 子集 `https://fonts.gstatic.com/s/spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4Cw.woff2`（下载后本地自托管，无运行时外部握手） |
| 许可 | SIL Open Font License 1.1，随字体入库：`web/static/fonts/OFL-SpaceGrotesk.txt`（OFL 文本 4,495 bytes） |
| @font-face | `base.css` 顶部：`font-family:"Space Grotesk"; src:url("/static/fonts/space-grotesk-latin-var.woff2?v=1") format("woff2"); font-weight:400 700; font-display:swap; unicode-range: latin`（实际书写为 latin 子集的码位区间 `U+0000-00FF … U+FFFD`） |
| 预加载 | `layout.html` 与 `admin_layout.html` head 内各一行 `<link rel="preload" href="/static/fonts/space-grotesk-latin-var.woff2" as="font" type="font/woff2" crossorigin>`（不改其它 head 结构/脚本） |

- 基础字体：`--clv-font` 首位为 `"Space Grotesk"`，后接中文系统栈（PingFang SC / Microsoft YaHei / Segoe UI / Noto Sans CJK SC / sans-serif）；`body` 使用 `--clv-font`。
- 展示字体：`--clv-font-display`（`"Space Grotesk"` + 同一中文系统栈），用于 `h1–h6`、`.brand`、`.page-title`、`.stat-num`、`.coin-count`、`.like-count`；标题/统计数字使用 `--clv-tracking-tight`，数字加 `font-variant-numeric: tabular-nums`。
- 等宽字体：`--clv-font-mono: ui-monospace, SFMono-Regular, Consolas, Menlo, monospace`（用于 `.mono`、JSON/密钥/代码片段）。
- 字号缩放：`html` 内联 `--clv-font-scale: N%`（`layout.html` 由用户偏好输出）；`main.container > *` 通过 `zoom`、`.chat-page` 通过 `font-size` 应用；`tokens.css` 仅保留 `100%` 兜底（机制保持不变）。

| Token | 值 | 典型用途 |
|---|---|---|
| `--clv-font-size-2xs` | `11px` | 徽标、角标、媒体大小 |
| `--clv-font-size-xs` | `12px` | 时间、元信息、标签 |
| `--clv-font-size-sm` | `13px` | 次要按钮、表格、辅助文字 |
| `--clv-font-size-base` | `14px` | 默认 UI 正文、表单标签 |
| `--clv-font-size-md` | `15px` | 帖子正文、评论正文 |
| `--clv-font-size-lg` | `16px` | 详情正文、移动端输入（防 iOS 缩放） |
| `--clv-font-size-xl` | `18px` | 卡片标题、弹窗标题 |
| `--clv-font-size-2xl` | `20px` | 后台页面标题 |
| `--clv-font-size-3xl` | `22px` | 页面标题 |
| `--clv-font-size-4xl` | `26px` | 统计数字、店铺标题 |
| `--clv-font-size-5xl` | `28px` | 文档一级标题 |

| Token | 值 |
|---|---|
| `--clv-font-weight-regular` | `400` |
| `--clv-font-weight-medium` | `500` |
| `--clv-font-weight-semibold` | `600` |
| `--clv-font-weight-bold` | `700` |
| `--clv-leading-tight` | `1.25` |
| `--clv-leading-snug` | `1.4` |
| `--clv-leading-normal` | `1.6` |
| `--clv-leading-relaxed` | `1.75` |
| `--clv-leading-loose` | `1.85` |
| `--clv-tracking-tight` | `-0.02em` |
| `--clv-tracking-normal` | `0` |
| `--clv-tracking-wide` | `0.02em` |
| `--clv-tracking-caps` | `0.08em` |

约定：
- 正文行长（measure）约 65–75ch；卡片内正文受容器宽度约束。
- 标题不使用渐变文字；用字号/字重/展示字体建立层级。
- 移动端输入控件（≤640px 目标）字号保持 16px，避免 iOS 自动放大。
- 不引入外部字体 CDN；新增字体必须自托管并随附许可文本；图标使用内联 SVG（现有约定）。
- 选中文本：`::selection { background: var(--clv-accent); color: var(--clv-on-accent); }`（浅色白字/主色 4.91，深色墨字/主色 6.33）。
- 细滚动条：`html { scrollbar-width: thin; scrollbar-color: var(--clv-border-strong) transparent; }` + `::-webkit-scrollbar` 8px，滑块 `--clv-border-strong`（聊天列表 `.chat-list` 仍可用自身规则覆盖）。
- `::placeholder` 统一 `--clv-muted`（浅 6.08 / 深 6.95）；原生控件 `accent-color: var(--clv-accent)`。
- 行内裸链接（`p`/`li` 中无 class 的 `a`）使用 `--clv-text-link`；带 class 的链接/按钮继续由组件层样式控制。
- 容器/页面留白由 `layout.css` 的 `.container`（移动 12px / 平板 20px / 桌面 24px + 左右安全区，底部 90px）负责，组件层布局不在本批改动；`base.css` 仅新增 `body { min-height: 100vh; min-height: 100dvh; }`、`body { overflow-x: clip }` 等基础项。
- 功能文字下限 11px（导航、按钮、标签、表格、元信息、时间）；仅非交互法律小字可放宽到 10px。`.avatar.avatar-login` 保持 11px，并改用 `--clv-card/--clv-text/--clv-border` 随主题变化。

## 6. 间距

4px 基准 + 常用半档，全部以 `--clv-space-*` 表达：

| Token | 值 | Token | 值 |
|---|---|---|---|
| `--clv-space-0` | `0` | `--clv-space-4-5` | `18px` |
| `--clv-space-0-5` | `2px` | `--clv-space-5` | `20px` |
| `--clv-space-1` | `4px` | `--clv-space-6` | `24px` |
| `--clv-space-1-5` | `6px` | `--clv-space-7` | `28px` |
| `--clv-space-2` | `8px` | `--clv-space-8` | `32px` |
| `--clv-space-2-5` | `10px` | `--clv-space-10` | `40px` |
| `--clv-space-3` | `12px` | `--clv-space-12` | `48px` |
| `--clv-space-3-5` | `14px` | `--clv-space-16` | `64px` |
| `--clv-space-4` | `16px` | | |

使用规则：紧凑控件内边距 6–12px；卡片内边距 14–18px；区块间距 14–24px；页面底部为胶囊导航预留 ≥90–100px + `env(safe-area-inset-bottom)`。不随意引入表外数值（存量组件在 Batch 2 归一）。

## 7. 圆角

| Token | 值 | 用途 |
|---|---|---|
| `--clv-radius-xs` | `6px` | 话题 chip、行内代码、方法标签 |
| `--clv-radius-sm` | `10px` | 输入框、按钮、小卡片（兼容接口） |
| `--clv-radius-md` | `12px` | 媒体缩略图、信息块 |
| `--clv-radius` | `16px` | 卡片、弹窗（兼容接口） |
| `--clv-radius-lg` | `var(--clv-radius)` | 语义大圆角（跟随兼容接口） |
| `--clv-radius-xl` | `20px` | 扫描卡片、玻璃面板 |
| `--clv-radius-2xl` | `28px` | 关于页标识容器 |
| `--clv-radius-3xl` | `36px` | 大型展示容器 / 开屏面板 |
| `--clv-radius-pill` | `999px` | 胶囊、标签、悬浮导航 |
| `--clv-radius-card` | `var(--clv-radius)` | 语义卡片圆角（跟随兼容接口） |
| `--clv-radius-control` | `var(--clv-radius-sm)` | 语义控件圆角（跟随兼容接口） |

圆形头像/指示灯使用 `50%`；自定义主题覆盖 `--clv-radius` 时，`--clv-radius-lg` 自动跟随。

## 8. 阴影

| Token | 浅色值 | 用途 |
|---|---|---|
| `--clv-shadow` | `0 2px 14px rgba(24, 34, 100, .07)` | 卡片默认（兼容接口；深色 `0 2px 16px rgba(0,0,0,.45)`） |
| `--clv-shadow-xs` | `0 1px 6px rgba(0, 0, 0, .1)` | 小浮层/头像（深色 `0 1px 6px rgba(0,0,0,.4)`） |
| `--clv-shadow-sm` | `var(--clv-shadow)` | 语义小阴影（跟随兼容接口） |
| `--clv-shadow-md` | `0 10px 28px rgba(0, 0, 0, .12)` | 悬浮卡片、推荐条（深色 `0 10px 28px rgba(0,0,0,.42)`） |
| `--clv-shadow-lg` | `0 20px 50px rgba(0, 0, 0, .18)` | 裁剪弹窗/对话框（深色 `0 20px 50px rgba(0,0,0,.52)`） |
| `--clv-shadow-xl` | `0 28px 70px rgba(0, 0, 0, .22)` | 扫描卡片、大型浮层（深色 `0 28px 70px rgba(0,0,0,.58)`） |
| `--clv-shadow-card` | `0 4px 18px rgba(29, 39, 110, .08)` | 语义卡片阴影（深色 `0 6px 24px rgba(0,0,0,.32)`） |
| `--clv-shadow-float` | `0 16px 44px rgba(24, 32, 90, .16)` | 悬浮层/弹层（深色 `0 18px 48px rgba(0,0,0,.46)`） |
| `--clv-shadow-pop` | `0 24px 64px rgba(10, 14, 32, .24)` | 模态/大浮层（深色 `0 28px 72px rgba(0,0,0,.58)`） |
| `--clv-glow-accent` | `0 10px 32px rgba(79, 91, 255, .3)` | 强调发光（深色 `0 10px 32px rgba(124,138,255,.3)`） |
| `--clv-glow-accent-strong` | `0 16px 48px rgba(79, 91, 255, .42)` | 强调发光加强（深色 `...rgba(124,138,255,.44)`） |
| `--clv-glow-coral` | `0 10px 28px rgba(255, 107, 107, .28)` | 珊瑚装饰发光（深色 `rgba(255,142,142,.24)`） |

规则：
- 常规层级使用中性黑阴影（带偏移与柔和模糊），避免在深色页面出现彩色模糊阴影；禁止零偏移大面积彩色光晕作为装饰。
- 方向 A 新增 `--clv-glow-accent` / `--clv-glow-accent-strong` / `--clv-glow-coral` 语义发光令牌，仅用于主操作/品牌强调面与珊瑚装饰，由 A2/C1/C2 按需应用；不得叠在正文/小字上影响对比度。
- 存量品牌光晕（`.fab`、`.chat-send`、`.capsule-indicator` 等粉紫投影）本批不改，留待 A2/C1 统一升级；作为已文档化的品牌识别例外。
- 深色下阴影更深，overlay 见下表；`--clv-shadow-sm` 仍跟随 `--clv-shadow`。

遮罩令牌：

| Token | 浅色值 | 深色值 | 用途 |
|---|---|---|---|
| `--clv-overlay` | `rgba(10, 14, 32, .5)` | `rgba(2, 4, 14, .62)` | 通用弹窗遮罩 |
| `--clv-overlay-soft` | `rgba(10, 14, 32, .28)` | `rgba(2, 4, 14, .34)` | 轻遮罩/浮层衬底 |
| `--clv-overlay-strong` | `rgba(10, 14, 32, .58)` | `rgba(2, 4, 14, .7)` | 扫描/裁剪遮罩 |
| `--clv-overlay-heavy` | `rgba(10, 14, 32, .66)` | `rgba(2, 4, 14, .78)` | 高遮罩/图片浮层 |

## 9. 层级 z-index

| Token | 值 | 层 |
|---|---|---|
| `--clv-z-below` | `-1` | 站点背景层 |
| `--clv-z-base` | `0` | 普通文档流 |
| `--clv-z-raised` | `2` | 局部浮起（头像快捷按钮等） |
| `--clv-z-sticky` | `30` | 顶部导航 `.topbar` |
| `--clv-z-fab` | `40` | 悬浮按钮、后台顶栏 |
| `--clv-z-capsule` | `45` | 底部胶囊导航 |
| `--clv-z-sidebar` | `50` | 后台侧栏 |
| `--clv-z-modal` | `100` | 通用弹窗 / 扫描遮罩起点 |
| `--clv-z-scan` | `120` | AI 审核扫描浮层 |
| `--clv-z-avatar-modal` | `1000` | 头像裁剪弹窗 |
| `--clv-z-splash` | `9999` | 开屏画面 |
| `--clv-z-skip-link` | `9999` | 跳转主内容链接 |
| `--clv-z-toast` | `10000` | 投币面板/最高浮层 |

新增浮层必须落在既有层级的相邻档位，不得随意使用 99999。

## 10. 断点、触控、安全区与指针

CSS 自定义属性不能用于 `@media` 查询，断点以规范常量 + 注释记录在 `tokens.css`，媒体查询写字面量：

| 档位 | 范围 | 规范 Token | 布局约定 |
|---|---|---|---|
| 手机 | ≤640px | `--clv-breakpoint-mobile-max: 640px` | 单列瀑布流/必吃榜、顶栏紧凑、胶囊导航等分（图标在上）、输入 16px、触控 ≥44px |
| 平板 | 641–1024px | `--clv-breakpoint-tablet-min: 641px` / `--clv-breakpoint-tablet-max: 1024px` | masonry/food-grid 2 列、后台侧栏抽屉、顶栏显示快捷入口与完整搜索 |
| 桌面 | ≥1025px | `--clv-breakpoint-desktop-min: 1025px` | masonry/food-grid 3 列、后台侧栏 216px 常驻、搜索 240px、容器 padding 24px |

移动优先实现（Batch 2）：
- 核心布局基样式=手机；`@media (min-width:641px)` 平板；`@media (min-width:1025px)` PC：`.container`、`.topbar`、`.masonry`、`.food-grid`、`.grid2/.grid2-cards`、`.chat-*`、`.help-paper`、`.detail-card`、`.doc-card`、`.sidebar/.admin-top/.admin-main`。
- `.masonry`：手机 1 列、平板 2 列、PC 3 列；`data-clv-cols` 用户偏好只在各断点上限内生效（手机恒 1 列）。
- `.food-grid`：手机 1 列、平板 2 列、PC 3 列（`minmax(0,1fr)` 不溢出）。
- 小屏微调保留并注释：≤380/≤340（顶栏/胶囊极窄屏）、≤560（聊天小屏、账号表单）、≤520（App 推荐条）、≤480（账号绑定按钮换行）。投币浮层历史 ≤600 小屏微调保留（Batch 6 再归一动效/死代码）。
- 弹窗/偏好/卡片编辑/头像裁剪/tip/admin-login：`100vh` 回退后紧跟 `100dvh`；`.modal-box`、`.prefs-box`、`.card-edit-box`、`.avatar-dialog` 具有 `max-height` 与 `overflow-y:auto`。
- 安全区：前台与后台均 `viewport-fit=cover`；`.topbar`、`.container`、`.notice-bar`、`.site-footer`、`.modal`、`.fab`、`.capsule-wrap`、`.sidebar`、`.admin-top`、`.admin-main` 使用 `env(safe-area-inset-*)`。`body.has-capsule-nav` 底部留白与胶囊/FAB 使用同一 `safe-area-inset-bottom`（手机 100px/96px，平板/PC 84px/82px + inset）。
- 横向溢出：`.table-scroll`、`.doc-table-wrap` 与 `.help-paper table` 自身 `overflow-x:auto`；聊天/评论/详情/帮助文档使用 `overflow-wrap:anywhere`；后台表格在 `.table-scroll` 内滚动。

触控目标（`@media (pointer: coarse)`）：
- 桌面（精细指针）下限 36px（`--clv-touch-target-dense`）；触屏（coarse）下限 44px（`--clv-touch-target`），由 `pages.css` 末尾共享最终覆盖统一设置，后置于所有组件规则，避免被压回。
- 覆盖：`.topnav a`、`.nav-quick a`、`.nav-search` 及按钮/输入、`.avatar-link`、`.nav-msg`、`.topnav-guide`、`.guest-btn`、`.chip`、`.chip-toggle`、`.btn`、`.icon-btn`、`.mini-btn`、`.mini-select`、`.star-input button`、`.reply-btn`、`.chat-more`、`.chat-jump`、`.view-all`、`.act`、`.avatar-quick`、`.food-tags span`、`.help-back`、`.about-site/.about-app-download`、`.doc-back`、`.back-link`、`.oauth-*`、`.check-row/.radio-row/.tip-like`、`.capsule-item`、`.chat-send`、`.chat-file-btn`、`#chat-text`、`.prefs-options button`、`.card-styles button`；后台 `.side-nav a`、`.side-foot a`、`.plugin-config-head`、`.admin-top .icon-btn`。
- 视觉尺寸小于 44px 的图标按钮（`.notice-close`、`.prefs-close`、`.media-remove`、`.chat-preview-remove`、`.tip-close`、`.tip-nav`）用 `::after` 居中热区扩大到 36px（桌面）/44px（触屏），图标本身视觉不变。

hover 与 touch：
- 64 条含 `:hover` 的规则全部包在 `@media (hover: hover) and (pointer: fine)` 内（混合选择器列表自动拆分为普通规则 + hover 规则），触摸端不会粘滞 hover。
- 可点击控件新增 `:active` 按压反馈（`transform: scale(.97)` / `opacity: .88`；卡片 `.995/.94`；120–180ms token 过渡），仅在 `@media (prefers-reduced-motion: no-preference)` 生效。
- 保留 `-webkit-tap-highlight-color: transparent` 去蓝框，但不再只依赖它：按压反馈覆盖按钮/卡片/链接/图标。
- `prefers-reduced-motion: reduce` 关闭全部动画/过渡（.01ms）并显式取消 hover/active 位移、`.reveal` 位移与 `.skeleton` 动画。

## 11. 动效

| Token | 值 |
|---|---|
| `--clv-duration-fast` | `120ms` |
| `--clv-duration-base` | `180ms` |
| `--clv-duration-medium` | `280ms` |
| `--clv-duration-slow` | `420ms` |
| `--clv-duration-page` | `240ms` |
| `--clv-duration-exit` | `140ms` |
| `--clv-stagger-step` | `28ms` |
| `--clv-ease-standard` | `cubic-bezier(0.22, 1, 0.36, 1)` |
| `--clv-ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` |
| `--clv-ease-linear` | `linear` |
| `--clv-motion-fast` | `var(--clv-duration-fast) var(--clv-ease-standard)` |
| `--clv-motion-base` | `var(--clv-duration-base) var(--clv-ease-standard)` |
| `--clv-motion-medium` | `var(--clv-duration-medium) var(--clv-ease-standard)` |
| `--clv-motion-slow` | `var(--clv-duration-slow) var(--clv-ease-standard)` |
| `--clv-motion-page` | `var(--clv-duration-page) var(--clv-ease-standard)` |
| `--clv-motion-exit` | `var(--clv-duration-exit) var(--clv-ease-standard)` |
| `--clv-duration-loop-fast` | `720ms`（功能性循环例外） |
| `--clv-duration-loop` | `1200ms`（功能性循环例外） |
| `--clv-duration-loop-slow` | `1600ms`（功能性循环例外） |
| `--clv-duration-loop-slower` | `2400ms`（功能性循环例外） |
| `--clv-duration-ambient` | `26s`（环境氛围漂移，非交互；reduced 关闭） |
| `--clv-duration-ambient-slow` | `32s`（网格呼吸，仅 opacity） |
| `--clv-motion-ambient` | `var(--clv-duration-ambient) var(--clv-ease-in-out)` |
| `--clv-motion-ambient-slow` | `var(--clv-duration-ambient-slow) var(--clv-ease-in-out)` |

规则：
- 交互动效时长 100–500ms；默认使用 `--clv-ease-standard`（`cubic-bezier(0.22, 1, 0.36, 1)`）的指数缓出。Batch 6 后分层 CSS 不再有 bounce `cubic-bezier`、裸 `ease`、raw 时间（`0s` 可见性延迟与 reduced 的 `.01ms` 除外）、`transition: all` 或 `will-change:left`。
- 只对 `transform` / `opacity` 做动画；旧 `scanShimmer`（`background-position`）与 `scanIndet`（`margin-left`）已改为 `transform` 平移/`translateX`，`tip-stage-flash`（`box-shadow`）与 `tip-brick-impact`（`filter`）已删除/改为仅 `transform`；`.progress > span`、`.scan-bar > span` 使用 `scaleX`（JS 同步 `style.transform`），`.tip-option` 位置仍为既有 `left` 布局（标准 token 缓动，作为视觉例外记录）。
- 功能性例外（已记录，不按 500ms 交互上限处理）：`.level-fill` 宽度过渡（`--clv-motion-medium` 标准缓动，服务端内联宽度）；`.capsule-indicator` 宽度过渡（`--clv-motion-base`，文字宽度自适应所需，同时移除 `will-change`）；`.ring-fg` 的 `stroke-dashoffset`/`stroke` 过渡（`--clv-motion-medium` / `--clv-motion-base`，AI 巡查进度）；`.site-splash` 淡出（`--clv-motion-slow`）。
- 功能性无限循环（不受 500ms 上限约束，统一 loop token + `linear`/`in-out`，reduced-motion 下禁用）：`.skeleton`、`.load-state.is-loading::before`、`.scan-card::after`、`.scan-bar > span::after`、`.scan-bar > span.indeterminate`、`.dots i`、`.ring-fg.spin`、`.scan-sweep`、`.chat-send.is-sending svg`。
- 新增入场（Batch 6）：`main.container` / `main.admin-main` 的直接内容加 `clv-page-enter`（opacity + translateY(6px)，`--clv-motion-page` 240ms，仅 `prefers-reduced-motion: no-preference` 的 CSS；避开固定定位弹层）；Feed 每批新增卡片由 `pages/feed.js` 加 `.is-entering`，`clv-card-stagger`（opacity + 8px）280ms、延迟最多 6 档 × 28ms（总 420ms），`backwards` 填充避免长期覆盖 hover/active，`animationend` + 520ms 兜底移除；reduced 下 JS 不添加、CSS 显式 `animation:none`。
- 弹层/抽屉：`.modal` / `.avatar-modal` / `.tip-modal` 入场为 overlay fade（`clv-overlay-in` 180ms）+ dialog `translateY/scale`（`clv-dialog-in` 或 `tip-sheet-in` 280ms，标准缓动）；`.scan-overlay` 使用 `scanFade`/`scanPop` 标准 token。四类均提供 `.is-closing` 退出样式（overlay opacity、dialog opacity/transform，`--clv-motion-exit` 140ms）。`CLV.modal` 在非 reduced 下加 `is-closing`，监听 `transitionend`（200ms 超时兜底：`EXIT_MS=140` + 60ms）后统一 hidden / 解锁 / 清 inert / 恢复焦点；`record.closing` 防重复关闭，`open` 可取消退出，`disableExit` 选项可跳过退出动画；reduced 或 `disableExit` 立即关闭。tip 的 `busy` 防关闭与成功结算路径保留。
- 滚动进场（Batch 6）：`.reveal` 仅在 `:where(html.clv-motion) .reveal` 下隐藏；`CLV.motion` 在 `ok()` 且支持 `IntersectionObserver` 时才给 `<html>` 加 `clv-motion`，首屏元素在同一任务内立即加 `is-visible`（避免闪烁），其余交给 IO；实时切到 reduced 时移除 `clv-motion`、断开 observer 并显示全部。模板只在安全内容块启用：`.food-card`（必吃榜）、`.about-card`、`.doc-section`、`.help-qa`；弹窗、表单、聊天、feed `.masonry` 容器不启用。
- 胶囊导航：点击延迟 300ms → 180ms（reduced 立即导航）；跨页颜色恢复同步 180ms；`.capsule-indicator` 使用 `--clv-motion-base` 标准缓动（transform + width 例外），无 `left` 过渡与 `will-change`。
- 投币/硬币：装饰动画统一压到 `--clv-motion-slow` 420ms（`tip-sheet-in` 280ms、`scanPop` 280ms 标准缓动）；JS `FX_MS = 460ms` 同步清理 `.is-hit` / 闪电 / 硬币节点 / `is-tossing`，成功后 460ms 关闭（reduced 0ms）；金币结算、`busy` 与关闭守卫不被跳过。
- Liquid Glass：桌面 `MAX = 24`，coarse 或窄屏（≤700px）`MAX = 12`；reduced-motion 不启用指针追踪（既有 `if (reduce) return`），不新增动画。
- 环境氛围（Batch A1）：`base.css` 中 `body::before` 用三处径向光晕（`--clv-atmos-glow-1/2/3`）叠加，`clv-atmos-drift` 26s `alternate`（仅 `translate3d` + `scale`）；`body::after` 为 `--clv-atmos-grid-size` 44px 的极细网格（`--clv-atmos-grid`），`clv-atmos-breathe` 32s `alternate`（仅 opacity）。两层均 `position: fixed; inset: 0; z-index: var(--clv-z-below); pointer-events: none`，不拦截点击；固定定位不参与文档滚动溢出，另以 `body { overflow-x: clip }` 作横向保险（不创建滚动容器、不影响纵向滚动）。移动端 ≤640px 关闭动画并降低网格不透明度；`prefers-reduced-motion: reduce` 下显式 `animation: none !important`；`body.has-site-bg`（自定义站点背景）隐藏氛围层；`body.guest-plain` 自 Batch A2 起保留氛围（仅以 `--clv-guest-bg` 作底色，不再纯白遮蔽）。此类长时间氛围动画不属于 500ms 交互上限，使用独立的 `--clv-duration-ambient*` 令牌（不是功能性 loop token）；frontend-check 仅对 `body::before/::after` 的 ambient 令牌放行 20–32s。
- 必须响应 `prefers-reduced-motion: reduce`：`base.css` 提供全局降级（动画/过渡 0.01ms、`scroll-behavior: auto`），并显式关闭新增 hover/active 位移、`.reveal`、`.skeleton`、页面进入、卡片错峰、弹层入场/退出、扫描/循环动画、胶囊指示器与氛围漂移；`liquid-glass.css` 保留自身 reduced-motion 处理（本批边界不含该文件）。

## 12. 焦点、键盘与无障碍

- 焦点环：`--clv-focus-ring-width: 2px`、`--clv-focus-ring-offset: 2px`、`--clv-focus-ring-color: var(--clv-accent-text)`、`--clv-focus-ring: 2px solid var(--clv-accent-text)`。
- `base.css` 使用 `:is(a, button, input, select, textarea, summary, [tabindex]):focus-visible { outline: var(--clv-focus-ring-width) solid var(--clv-focus-ring-color) !important; outline-offset: var(--clv-focus-ring-offset) !important; }`（输入控件 `outline-offset:1px`），`!important` 压过历史 `outline:0/none` 与插件内联样式；所有无替代的 `outline:0/none` 已清除。
- 搜索框：`.nav-search:focus-within` 显示焦点环 + 输入自身焦点环；滑块 `#prefs-font:focus-visible` 使用 `outline-offset:6px`；`.food-tags input:focus-visible + span` 与 `.media-item:has(input:focus-visible)` 为视觉隐藏控件提供可见焦点环。
- 焦点颜色随主题：浅色 `#3641c9`（对白 7.62:1），深色 `#b6c0ff`（对卡片 9.99:1）；焦点环颜色始终为 `var(--clv-accent-text)`。
- 提供 `.skip-link` 跳到 `#main-content`（`--clv-accent` 底 + `--clv-on-accent` 字：浅色白字 4.91:1 / 深色墨字 6.33:1，`:focus-visible` 用 `--clv-text` 轮廓）；captcha / admin-verify / card / prefs / avatar / donate / tip 弹层统一由 `CLV.modal` 提供 Tab 焦点陷阱、Esc、关闭后焦点恢复、背景 inert 与引用计数滚动锁（`body.modal-open` / `body.tip-open`）。
- 对比度要求 WCAG 2.1 AA：正文 ≥4.5:1，大号文字 ≥3:1；本文件第 3.4 节列出已测组合。
- 动态状态区（Batch 5 收口）使用 `role="status"` + `aria-live="polite"`：`#prefs-status`（profile 弹窗与 settings 页各一处）、`#notify-status`、`#prefs-bg-status`、`#card-status`、`#self-update-msg`、`#migrate-ok`、`#bind-email-status`、`#food-rate-status`、`#comment-reply-tip`、`#load-state`，以及 `#masonry` 与聊天列表的 `aria-live="polite"`。错误节点使用 `role="alert"`：`#captcha-err`、`#admin-verify-err`、`#compose-err`、`#migrate-err`、`#chat-err` 及必吃榜表单 `.form-err`；JS 动态填充的 `.form-err` 必须带 `role="alert"`。
- `[aria-busy="true"]` 标记进行中的异步操作并禁用重复点击：feed 加载中的 `#masonry`、`#self-update-btn`、`#migrate-start`（上传/轮询）、巡查 `#patrol-overlay` 与 `#patrol-btn`、发布确认/发布按钮、评论与聊天“加载更早”、聊天发送按钮；结束、失败或弹层隐藏时清除。后台侧栏当前项由 `pages/admin.js` 初始化时补 `aria-current="page"`（`.side-nav a.active` 与 `.side-foot a.active`）；迁移进度 `#migrate-progress` 为 `role="progressbar"`（`aria-valuemin/max/now`，`setBar` 同步）。
- 触控目标 ≥44px（coarse）/桌面 ≥36px；不得仅用 hover 暴露关键操作。
- 标题与地标（Batch 3）：每个 `pg_*` 页面块恰有一个 `<h1>`；没有可见标题的 15 个页面使用 `<h1 class="sr-only">` 准确中文标题（如“帖子详情”“发布新帖”“设置”），已有可见 `<h1>` 的页面不重复。前台 skip-link 指向 `#main-content`；后台 `admin_layout.html` 提供 `<a class="skip-link" href="#admin-main">跳到主要内容</a>`，`<main id="admin-main">`，侧栏 `<aside id="sidebar" aria-label="管理导航">`，`#side-toggle` 声明 `aria-controls="sidebar" aria-expanded="false"`（展开状态由 JS 同步）。
- 弹层语义（Batch 3）：`.modal-box` / `.tip-sheet` / `.avatar-dialog` 统一 `role="dialog" aria-modal="true" aria-labelledby="…"`，标题元素提供唯一 id：`captcha-title`、`admin-verify-title`、`donate-title`、`prefs-title`、`card-title`、`avatar-title`、`tip-title`。新增弹层必须沿用该结构。
- 可访问名称（Batch 3）：可见 `input` / `select` / `textarea` 必须有包裹 `<label>`、`label[for]` 或 `aria-label`；评论昵称/正文、验证码、必吃榜评价、私信内容、学校名称、后台商店搜索及评论/审计搜索已补齐（`frontend-check` 会扫描全部模板，当前 0 个缺失）。验证码刷新 `#captcha-box` 与 `#food-captcha-box` 均为 `role="button" tabindex="0" aria-label="刷新验证码"`，Enter/Space 由 `pages/compose.js` 与 `pages/food.js` 触发刷新（Batch 4 已补齐）。
- 分段控件（Batch 3/4）：`.prefs-options`、`.card-styles`、`.star-input` 容器带 `role="group"` + `aria-label`；按钮带服务端初始 `aria-pressed`——主题 8 项按 `.prefs.Theme`、列数 3 项按 `.prefs.Columns`、名片配色 6 项按 `.card.Style`（仅当前项 true）；星级按钮按 `.place.MyScore` 累计填充（`1..MyScore` 为 true，与 `.active` 视觉一致）。点击切换时由 `pages/settings.js`、`pages/profile.js`、`pages/food.js` 同步更新 `aria-pressed`，模板不得改成写死值。胶囊导航当前页入口带 `aria-current="page"`。
- Toast / 动效（Batch 4）：`CLV.toast` 使用 `.toast-region`（`role=status`、`aria-live=polite`）队列、最多 3 条可见、自动消失、点击关闭，替换阻塞式 `alert()`；`CLV.motion` 实时响应 `prefers-reduced-motion`，聊天平滑滚动、胶囊跨页延迟、开屏计时、投币动画/结算时机与 `.reveal` 均按此降级，功能完成与状态结算不被跳过。后台侧栏 `#side-toggle` 同步 `aria-expanded`，≤1024 支持 Esc/外点关闭与焦点管理，≥1025 常驻且不添加冲突的 tabindex/inert。
- 表格语义（Batch 3）：所有 `<table>` 必须被 `.table-scroll`（数据表）或 `.doc-table-wrap`（协议/手册文档表）包裹；`legal.html` 的 5 个表格统一使用 `.doc-table-wrap`，后台 `.kv-table` 使用 `.table-scroll`。每张表带 `<caption class="sr-only">` 概述；`thead` 的 `<th>` 带 `scope="col"`，`.kv-table` 行表头带 `scope="row"`。

## 13. 组件清单

| 分组 | 主要选择器 / 文件 | 说明 |
|---|---|---|
| 全局骨架 | `body`, `.container`, `.card`, `.muted`, `.mono`, `[hidden]` | 背景/文字/卡片基座；卡片使用 `--clv-card/--clv-radius/--clv-shadow/--clv-border`（分层归属见 §2.1） |
| 顶部导航 | `.topbar`, `.brand`, `.topnav`, `.nav-search`, `.nav-quick`, `.nav-msg`, `.nav-badge`, `.avatar-link`, `.topnav-guide` | sticky 顶栏、搜索胶囊、未读角标、访客/登录态 |
| 公告与背景 | `.notice-bar`, `.site-bg`, `body.has-site-bg`, `.app-recommend` | 公告条、站点/个人背景、Android 网页推荐条 |
| 底部导航 | `.capsule-wrap`, `.capsule-nav`, `.capsule-item`, `.capsule-indicator`, `.fab`, `.site-footer` | 胶囊主导航、滑块指示器、悬浮发帖/添加店铺 |
| 瀑布流 | `.masonry`, `.post-card`, `.card-head`, `.nickname`, `.row-actions`, `.media-grid`, `.media`, `.video`, `.content`, `.preview-comments`, `.card-actions`, `.act`, `.card-foot`, `.load-state`, `.sentinel` | 帖子卡片、媒体网格、互动、加载/重试 |
| 详情与评论 | `.detail-card`, `.detail-content`, `.comments`, `.comment-item`, `.comment-body`, `.comment-form`, `.rules`, `.comment-replies`, `.reply-item` | 帖子详情、楼中楼、规则折叠 |
| 表单与按钮 | `.btn`, `.btn-primary`, `.btn-ghost`, `.btn.danger`, `.btn-block`, `.icon-btn`, `.mini-btn`, `.mini-select`, `label`, `input`, `select`, `textarea`, `.radio-row`, `.check-row`, `.perm-fieldset`, `.code-row`, `.form-err`, `.form-ok`, `.auth`, `.auth-alt` | 统一控件；输入 44px 高；错误/成功提示 |
| 强调面 | `.btn-primary`, `.avatar`, `.chip.active`, `.fab`, `.post-badge`, `.step-dot.active`, `.side-nav a.active`, `.capsule-item.is-active`, `.chat-send`, `.app-recommend-download`, `.about-app-download`, `.prefs-options button.active` | 粉紫渐变面 + `--clv-on-accent` 深墨色文字/图标 |
| 话题与标签 | `.topic-chips`, `.chip`, `.chip-toggle`, `.tag`, `.tag.ok/.warn/.danger`, `.status-badge`, `.level-badge`, `.lv1`–`.lv6` | 话题 chip（浅色/深色独立配色）、状态标签、等级徽章 |
| 发帖与上传 | `.compose`, `.compose-hint`, `.media-field`, `.drop-zone`, `.media-previews`, `.media-thumb`, `.media-remove`, `.edit-media`, `.media-item`, `.progress`, `.captcha-modal-box` | 富媒体上传、验证码弹窗、进度条 |
| 个性化设置 | `.prefs-box`, `.prefs-group`, `.prefs-label`, `.prefs-options`, `.prefs-close`, `#prefs-font`, `.prefs-bg-preview`, `.profile-card`, `.card-styles` | 主题/列数/字号/语言/背景/名片风格 |
| 私信与聊天 | `.conv-list`, `.conv-item`, `.msg-thread`, `.msg-row`, `.msg-form`, `.chat-page`, `.chat-head`, `.chat-list`, `.chat-msg`, `.chat-bubble`, `.chat-composer`, `.chat-send`, `.chat-empty`, `.chat-jump` | 私信线程与公共聊天室；聊天区支持字号缩放 |
| 必吃榜 | `.food-hero`, `.food-card`, `.food-tags`, `.food-rate`, `.food-detail`, `.food-review`, `.review-item` | 店铺卡片、评分、评价 |
| 投币 | `.tip-modal`, `.tip-panel`, `.coin-btn`, `.coin-stat`, `.coin-panel`, `.clv-mp-*` | 投币按钮、面板与动画（样式在 components.css） |
| 关于/文档 | `.about-page`, `.about-card`, `.about-logo`, `.about-app-download`, `.about-site`, `.doc-card`, `.doc-section`, `.doc-table-wrap`, `.help-doc`, `.help-paper`, `.help-toc`, `.help-qa` | 关于页、协议/隐私、使用手册（液态玻璃文档）；Batch 6 清理 `.about-manual`、`.doc-table` 死类 |
| 安装向导 | `.install-wrap`, `.install-head`, `.steps`, `.step-dot`, `.install-card`, `.install-step`, `.grid2` | 三步安装流程 |
| 后台 | `.admin-body`, `.admin-login-wrap`, `.sidebar`, `.side-brand`, `.side-nav`, `.side-foot`, `.admin-top`, `.admin-main`, `.stat-grid`, `.stat`, `.table-card`, `.table-scroll`, `.table`, `.page-title`, `.pager`, `.settings-form`, `.plugin-config`, `.store-grid`, `.store-card`, `.api-list`, `.kv-table`, `.admin-bg-preview` | 仪表盘/管理表格/设置/插件/迁移/备份；跟随 `--clv-*` 令牌，auto 深色 |
| 浮层 | `.modal`, `.modal-mask`, `.modal-box`, `.scan-overlay`, `.scan-card`, `.scan-rings`, `.scan-bar`, `.avatar-modal`, `.avatar-dialog`, `.avatar-stage` | 通用弹窗、AI 扫描、头像裁剪；遮罩使用 `--clv-overlay*` |
| A2 壳层与首页 | `.topbar-inner`, `.brand-mark`, `.nav-search`, `.capsule-nav`, `.fab`, `.notice-bar`, `.splash-wordmark`, `.splash-progress`, `.home-layout`, `.home-main`, `.home-side`, `.side-card`, `.side-topic`, `.side-link`, `.side-brand-card` | 顶栏玻璃/品牌徽章/移动两行；胶囊与 FAB 渐变；首页主信息流 + 粘性侧栏（≥1025 显示，≤1024 隐藏）；开屏氛围渐变 + wordmark + 加载条；music 插件 `.clv-mp-fab`/`.clv-mpf` 避让 |
| 插件与增强 | `.lg-host`, `.lg-layer`, `.lg-warp`, `.lg-shine`, `{{.header_html}}`, `{{.footer_html}}`, `{{.head_end}}`, `{{.body_end}}`, `{{.admin_head_end}}`, `{{.admin_body_end}}`, `filter.theme.css` | Liquid Glass 增强与插件插槽；不得擅自改名或移除 |

组件规则：
- 卡片不嵌套卡片；浮层内容使用 `.modal-box` / `.avatar-dialog` / `.scan-card`，不套 `.card`。
- 按钮主操作每屏一个主强调；次要操作用 `.btn-ghost`；危险操作使用 `.danger` 文案并配确认。
- 图标与文字同时表达含义；装饰图标 `aria-hidden="true"`，纯图标按钮必须有 `aria-label`。

### 13.1 局部模板与复用约定（Batch 3）

`web/templates/partials.html` 由 `template.ParseFS(web/templates/*.html)` 自动纳入，集中放置跨页面复用的 `{{define}}` 局部模板；不新增 Go 模板函数（`FuncMap` 仍只有 `nl2br/datefmt/snippet/substr0/coins/plus1/minus1/pageContent`，不使用 `dict`）。

| 局部模板 | 传入上下文 | 契约 |
|---|---|---|
| `csrf_field` | csrf 字符串（`.csrf` / `$.csrf`） | 唯一 `<input type="hidden" name="_csrf" value="{{.}}">` 定义。核心模板只写 `{{template "csrf_field" .csrf}}` 或 `{{template "csrf_field" $.csrf}}`，保留原有 `with`/`range` 上下文表达式，不得再出现裸 `name="_csrf"`。当前 62 处（`.csrf` 36 / `$.csrf` 26）。 |
| `prefs_controls` | 页面数据（`.prefs`、`.Page`） | 通知偏好 / 主题 / 个人背景图 / 每行帖子数 / 字体大小整组；`pg_profile` 设置弹窗与 `pg_settings` 共用（各一处 `{{template "prefs_controls" .}}`）。保留全部原有 ID、`data-group`、文案与自动保存行为；语言选项按 `.Page == "pg_profile"` 显示 `English (beta)`，其余显示 `English`。 |

- 既有 `pg_*`、`layout.html`、`admin_layout.html`、`tip_modal` 与 14 个插件插槽（`head_end`/`body_end`/`header_html`/`footer_html`/`compose_after`/`detail_actions_after`/`detail_after`/`comments_after`/`profile_after`/`admin_head_end`/`admin_body_end`/`admin_sidebar_after`/`admin_dashboard_after`/`admin_settings_after`）均为兼容契约，不得改名或删除；插件仍可覆盖同名 `{{define}}`。
- 评论 `comment_item` 暂未抽为局部模板：顶层评论与 `reply-item` 在头像节点、等级徽章、`reply-item` class 与嵌套回复结构上不一致，强行抽离会改变 DOM/class；维持现状。
- 新增共享片段优先放入 `partials.html`；页面专属结构留在对应 `pg_*` 块内，避免为抽离引入新模板函数或改变原有 DOM id/class。

## 14. 加载 / 空 / 错误 / 成功态约定

| 状态 | 既有实现 | 约定 |
|---|---|---|
| 加载 | `.load-state.is-loading`（旋转指示）、按钮 `disabled` + `.act.like-btn[disabled]`（透明度 .55）、`.progress > span`、`.scan-overlay/.scan-card`、`.chat-send.is-sending`、`.dots`、`.skeleton`、`[aria-busy="true"]`；**Batch 5** Feed 首次加载由 `pages/feed.js` 向 `#masonry` 注入 4 个 `.feed-skeleton-card`（`.sk-line`/`.sk-media` 复用 `.skeleton`，含 `aria-hidden="true"`） | 加载必须有可见反馈并防止重复提交；文本保持“加载中…”或具体动作；不要用整屏骨架屏；骨架只用于首次加载（JS 注入，无 JS 不渲染），首次请求完成（成功/空/失败）立即移除，加载中 `#masonry` 带 `aria-busy="true"`；骨架使用 `--clv-border`/`--clv-card`，reduced-motion 下关闭动画（base.css 全局 + `.feed-skeleton-card .skeleton` 显式规则） |
| 加载失败 | `.load-state.is-retry`（可点击重试，`#load-state` 容器带 `aria-live="polite"`，重试态 JS 增设 `role="button"` + `tabindex="0"` + Enter/Space）、`.error-state`、`.toast-region/.toast` | 提示问题 + 可重试入口；重试按钮恢复可点击；不得静默失败；聊天轮询连续 2 次失败在现有 `#chat-err` 显示“网络异常，正在重试…”，轮询恢复时只清除该条轮询错误，不覆盖发送/加载错误 |
| 空 | `.empty`、`.empty-state`（统一在 base.css）、`.chat-empty`、`.prefs-bg-preview.is-empty`、后台表格 `td.empty`、列表 `li.empty` | 空态说明“当前没有什么”+ 下一步可做什么；居中、使用 `--clv-muted`，不伪装成错误；表格用 `colspan` 覆盖整行 |
| 错误 | `.form-err`、`.chat-err.form-err`、`.error-state`、`role="alert"`、`#install-err`、`#migrate-err`；**Batch 5** 动态错误节点 `#captcha-err`、`#admin-verify-err`、`#compose-err`、`#migrate-err`、`#chat-err` 与必吃榜表单 `.form-err` 全部带 `role="alert"` | 错误文本说明原因与恢复方式，使用 AA 危险文本色；JS 动态填充的 `.form-err` 必须带 `role="alert"`；不得只靠颜色 |
| 成功 | `.form-ok`、`.status-badge.ok`、`.tag.ok`、`role="status"`；**Batch 5** `#migrate-ok`、`#self-update-msg` 及上述 `role="status"` + `aria-live="polite"` 状态节点 | 简短确认动作已完成；自动保存状态（设置页）用 `.prefs-status`（`role="status" aria-live="polite"`）；不打断操作流 |
| 禁用 | `[disabled]`、`.btn:disabled` 等价样式、`.act.like-btn[disabled]` | 保持可读对比（不得低于 4.5:1 或明显不可辨），禁用态与加载态可区分 |
| 提示 | **新增** `.toast-region` / `.toast`（`role="status"` 由 JS 设置）；`.toast.is-leaving` 退出 | 反色高对比（`--clv-text` 底 / `--clv-bg` 字），底部避开胶囊 + `safe-area-inset-bottom`；不抢焦点，不阻断操作 |
| 揭示 | `.reveal` / `.reveal.is-visible`（或 `.is-revealed`）；**Batch 6** 隐藏只在 `:where(html.clv-motion)` 下生效 | 最小入场（opacity + 8px 位移，`--clv-motion-medium`）；无 JS / 不支持 IO / reduced-motion 时内容始终可见；`CLV.motion` 实时切换 reduced 时移除观察并全部显示 |

状态色必须来自成功/警告/危险/信息令牌；Batch 2 已将 `.form-err`、`.form-ok`、`.tag`、`.status-badge`、`.method`、扫描状态色统一迁移到状态令牌。

## 15. 后台深色专项

- 入口：`admin_layout.html` 根节点 `data-clv-theme="auto"`；无独立主题切换 UI（沿用系统设置）。
- 浅色外观：卡片 `--clv-card #ffffff`、页面底 `--clv-bg #f4f6ff`、表头 `--clv-bg #f4f6ff`、输入框 `--clv-card`、主文字 `--clv-text #11152f`、次级 `#3f4665`、次要 `#5a6180`、边框 `#e2e6f5`。
- 深色外观：页面底 `#0a0e20`、卡片 `#121830`、抬升表面 `#191f3d`、文字 `#e9edff`、次要文字 `#98a2c7`、边框 `#242c52`、表头 `#0a0e20`、输入框 `#121830`；状态徽标/提示使用深色语义令牌；主操作渐变 `#7c8aff→#a18cff` 配墨色 on-accent `#0a0e20`。
- 侧栏保持 `#1f2430` 底、`#cfd4e0` 字（`admin.css` 不在本批边界）；激活项使用品牌渐变 + `--clv-on-accent`（浅色白字 4.91+ / 深色墨字 6.33+）。
- `admin_layout.html` head 同样预加载 Space Grotesk（见 §2.1）；后台字体与前台一致。
- 后台登录页 `.admin-login-wrap` 同样跟随 auto 深色（`100vh` + `100dvh` 回退、安全区）。
- 后台响应式：`≤1024px` 侧栏为抽屉（关闭态 `visibility:hidden; pointer-events:none`；`.open` 才可交互），主内容全宽；`≥1025px` 侧栏常驻、主内容左边距 216px、隐藏 `#side-toggle`。
- 后台表格/输入/卡片/统计卡/提示全部使用主题令牌：`.method`（柔和底+AA 文本）、`.form-ok`、`.stat-num.warn`、`.plugin-config-arrow`、`.tag`、`.table th` 已 token 化；后台浅色外观与改动前一致。

## 16. 兼容与禁止事项

必须保留：
- 所有现有 `--clv-*` 名称作为覆盖接口（含 `--clv-accent`, `--clv-accent-2`, `--clv-accent-soft`, `--clv-bg`, `--clv-bg-image`, `--clv-card`, `--clv-text`, `--clv-muted`, `--clv-border`, `--clv-radius`, `--clv-radius-sm`, `--clv-shadow`, `--clv-font`, `--clv-text-2`, `--clv-accent-text`, `--clv-on-accent`, `--clv-warn-text`, `--clv-danger-text`, `--clv-line`, `--clv-soft`）。
- 方向 A 新增名称同样作为兼容/语义接口：`--clv-accent-hover`, `--clv-accent-soft-strong`, `--clv-bg-alt`, `--clv-card-2`, `--clv-border-strong`, `--clv-border-subtle`, `--clv-coral`, `--clv-coral-text`, `--clv-coral-soft`, `--clv-font-display`, `--clv-surface-raised`, `--clv-surface-sunken`, `--clv-surface-overlay`, `--clv-text-link`, `--clv-text-inverse`, `--clv-border-focus`, `--clv-atmos-glow-1`, `--clv-atmos-glow-2`, `--clv-atmos-glow-3`, `--clv-atmos-grid`, `--clv-atmos-grid-size`, `--clv-radius-3xl`, `--clv-radius-card`, `--clv-radius-control`, `--clv-shadow-card`, `--clv-shadow-float`, `--clv-shadow-pop`, `--clv-glow-accent`, `--clv-glow-accent-strong`, `--clv-glow-coral`, `--clv-duration-ambient`, `--clv-duration-ambient-slow`, `--clv-motion-ambient`, `--clv-motion-ambient-slow`, `--clv-overlay-soft`。
- `window.CLV` 全局及其 `api`、`el`、`toast`、`fingerprint`、`hooks`（`cardHtml`, `cardEl`, `afterRender`）、`version`、`csrf`、`userID`、`coinBalance`、`tippedAuthors` 字段；`CLV.api` 的 JSON / `{ok:false,status,msg}` 返回语义与 302→HTML 登录失效提示。
- `window.dismissNotice`、`window.openDonate`、`window.closeDonate` 与全局 `data-confirm` 拦截；`/static/chat.js`、`/static/app.js`（兼容 shim）URL。
- `pg_*` 模板名、`/theme.css`、`filter.theme.css`、现有 DOM id 与插件插槽。
- 资源 URL 的 `?v={{.assetVer}}` 缓存刷新方式。
- `--clv-font-scale` 由模板内联设置。

禁止：
- 新增前端依赖、构建工具、SPA 或外部字体 CDN（自托管字体仅限 `web/static/fonts/` 下已入库的 Space Grotesk 与 OFL 许可；禁止 `fonts.googleapis.com` / `fonts.gstatic.com` 等运行时外链）。
- 在 `app.css` 重新声明 `:root` 或 `html[data-clv-theme]` 主题变量/覆盖。
- 在 `themes.css` 中改成 `:where()` 等零优先级选择器（会被 `/theme.css` 的 `:root` 默认值覆盖）。
- 用 `!important` 把后台固定为浅色；在强调面上硬编码白色或墨色（强调面文字必须 `--clv-on-accent`：浅色白字 / 深色墨字）。
- 用 `--clv-coral #ff6b6b` 作浅底文字，或把旧粉紫（`#ff7ba9` 等）恢复为默认主色/背景/星色。
- 在布局/组件层重复声明 `body::before/::after` 氛围层、让氛围层拦截点击或产生横向滚动；reduced-motion 下不得开启氛围动画。
- 删除 `theme-default.css` 的兼容兜底或改变 `ThemeCSS` 输出顺序。
- 在 `layout.html` / `admin_layout.html` 重新加载 `app.css`（会重复加载）；在 `app.css` 里写除 `@import` 以外的规则。
- 新增未包裹的 `:hover`（必须位于 `@media (hover: hover) and (pointer: fine)`）。
- 用 `outline:0/none` 移除焦点而不提供替代；覆盖/降低强制 `:focus-visible` 环。
- 弹层只写 `100vh` 不写 `100dvh` 回退；弹窗不设 `max-height`/`overflow-y`。
- 写死浅色背景/文字让深色或 auto 深色失效（`guest-plain`、`tip-sheet`、`msg-row.mine`、`tag`、`chip`、`method`、`form-*` 等必须走令牌）。
- 触控交互控件在 coarse 指针下小于 44px（桌面精细指针 <36px）；后置规则把已设置的最小尺寸压回。

## 17. 验证与已知存量缺口

验证：
- `node scripts/frontend-check.mjs`（Batch A2 扩展后，487 项）：在 Batch A1 的 450 项基础上新增壳层/共享组件/首页/音乐插件避让/新对比度检查（37 项）。A1 阶段在 Batch 6 的 375 项基础上新增方向 A 基础层检查——Space Grotesk woff2（wOF2 头/体积）与 OFL、@font-face 与 preload、无外部字体 CDN、token 新色板/表面/珊瑚/氛围/发光/圆角/ambient 动效、旧粉紫默认值清零、7 主题（light / dark / auto + 5 预设）完整变量与 AA 对比度（含 on-accent、accent-text、text/muted、chip、star、状态、coral、focus）、dark 与 auto 深色逐项一致、氛围层低层/不拦截/移动端降级/reduced-motion 关闭/overflow-x:clip、DESIGN 全量 token 同步。保留 Batch 2–6 的 CSS、模板组件化、无障碍、状态/ARIA、JS 模块化与动效/清理检查。
- 原 Batch 5 检查：Feed 骨架注入/移除与 `aria-busy`、`components.css` 骨架样式与 reduce-motion、`#load-state` 的 `aria-live` 与重试键盘、9 类状态节点的 `role=status` + `aria-live=polite`、5 类错误节点的 `role=alert` 与可编辑模板内 `.form-err` 全覆盖、预览 `<img>` 占位 `src`、self-update 走 `CLV.api` 且无裸 `fetch`、侧栏 `aria-current`、迁移 `progressbar` + `aria-valuenow` + `aria-busy`、巡查/发布 `aria-busy`、聊天轮询失败提示与清除隔离。
- 原 Batch 4 检查（JS 模块化）——18 个模块文件存在、逐文件 `node --check`、IIFE + `window.CLV`、CLV 契约字段与 `CLV.api` 语义、`CLV.hooks` 三钩子、toast 队列/可访问、无 `alert()`、modal 焦点/Esc/焦点恢复/引用计数滚动锁/inert、theme matchMedia 与旧 `addListener`、motion/reveal/reduced-motion、`aria-pressed` 更新、评论与聊天加载更早的 loading/`aria-busy`/恢复、验证码键盘刷新、后台抽屉 `aria-expanded`/Esc/外点、全局 `data-confirm`、21 个旧 init 的归属与 5 个新 init 注册、`main.js` 调度、`app.js` 小 shim、`chat.js` 复用 `CLV.api`/`CLV.core`、layout/admin 脚本顺序与条件映射、`data-page`、`/static/chat.js` URL、front 无 chat 标签、food-captcha 语义、胶囊与 self-update 内联脚本迁移。
- `/opt/go1.27.4/bin/go test -mod=readonly ./...`：模板/静态资源/路由回归。
- `/opt/go1.27.4/bin/go vet ./...`：Go 静态检查。
- 人工（后续可运行环境）：切换 7 个主题、系统深浅色下 auto、后台浅/深色、自定义主题 `/theme.css` 与 `filter.theme.css` 覆盖；三端（≤640 / 641–1024 / ≥1025）与 pointer: coarse 真机触控。

Batch 2 已修复（不再列为缺口）：
- 分层 CSS 与移动优先三端断点（container/topbar/masonry/food-grid/chat/help/admin 侧栏）。
- 对比度：`.skip-link`、`.nav-badge`、`.avatar.avatar-login` 字号、`.form-err`、`.form-ok`、chip 激活、`.method`、`.plugin-config-arrow`、`.star-input`、`.tag`、扫描状态色、`.msg-row.mine`、`.task-reward`、帮助文档链接、`.status-badge`、coins 标签；`guest-plain` 深色不再白底、`.tip-sheet` 不再固定浅底。
- 焦点：清除 `outline:0/none`，强制 `:focus-visible` 环，搜索框/滑块/隐藏 checkbox 焦点环。
- 触控 36/44px、hover 全部 guarded、`:active` 反馈、safe-area、100dvh、后台抽屉与关态不可交互。

Batch 3 已修复（不再列为缺口）：
- 模板组件化：新建 `partials.html`，62 处 CSRF 隐藏域统一走 `csrf_field`；`pg_profile` 设置弹窗与 `pg_settings` 的通知偏好/主题/背景图/列数/字号整组抽为 `prefs_controls`（语言文案差异与全部 ID 保留）。
- 语义与无障碍：15 个缺失 `<h1>` 的页面补 `sr-only` h1（53 个 `pg_*` 各恰一个）；captcha/admin-verify/donate 三个弹层补齐 dialog 语义；`#captcha-box` 按钮语义；评论/验证码/评价/私信/学校/后台搜索等可见控件补齐可访问名称；`.prefs-options`/`.card-styles`/`.star-input` 增加分组与初始 `aria-pressed`；后台 skip-link、`#admin-main`、侧栏标签与 `#side-toggle` 状态属性；胶囊导航 `aria-current`。
- 表格：`legal.html` 5 个表格使用 `.doc-table-wrap`，后台 `.kv-table` 使用 `.table-scroll`，其余表格保留既有包裹；全部 22 个表格补 `sr-only` caption，表头补 `scope`。

Batch 5 已修复（不再列为缺口）：
- 加载/空/错误态：Feed 首次加载 JS 注入 4 个 `.feed-skeleton-card` 骨架（成功/空/失败立即移除，无 JS 不受影响），`#masonry` 加载期间 `aria-busy="true"`；`components.css` 增加最小 skeleton 样式与 reduce-motion 关闭；`#load-state` 补 `aria-live="polite"` 并保留重试 `role=button`/`tabindex`/Enter/Space；聊天轮询连续失败显示“网络异常，正在重试…”且成功只清除轮询错误。
- 状态语义：`#prefs-status`（2 处）、`#notify-status`、`#prefs-bg-status`、`#card-status`、`#self-update-msg`、`#migrate-ok`、`#bind-email-status`、`#food-rate-status`、`#comment-reply-tip` 补 `role="status"` + `aria-live="polite"`；`#captcha-err`、`#admin-verify-err`、`#compose-err`、`#migrate-err`、必吃榜表单 `.form-err` 补 `role="alert"`。
- 异步与无障碍：self-update 改走 `CLV.api`（统一 CSRF/非 JSON/302 会话提示）并加 `aria-busy`；后台侧栏 active 链接补 `aria-current="page"`；迁移上传/轮询期间 `aria-busy` + `#migrate-progress` 改 `role="progressbar"`（`aria-valuenow` 随 `setBar` 更新），保留 XHR 上传进度与文案；巡查 overlay/按钮运行期间 `aria-busy`，完成/失败/隐藏时清理；发布确认/发布按钮 `aria-busy`。

Batch 4 已修复（不再列为缺口）：
- JS 分层：`web/static/js/{core,ui,pages}` + `main.js`，全部 IIFE + `window.CLV`；`app.js` 缩为 <5KB 兼容 shim；`chat.js` 原地复用 `CLV.api`/`CLV.core`/`CLV.motion`，保留 `/static/chat.js` URL。
- 通用交互：`CLV.toast` 非阻塞队列/可访问/自动消失/点击关闭；`CLV.modal` 统一焦点陷阱、Esc、焦点恢复、inert 与引用计数滚动锁；`CLV.theme` 实时系统主题；`CLV.motion` 实时 reduced-motion 与 reveal；`data-confirm` 全局委托。
- 无障碍：验证码 Enter/Space 刷新；prefs/card/star `aria-pressed` 更新；后台抽屉 `aria-expanded`/Esc/外点/焦点；评论与聊天加载更早的 loading/`aria-busy`/失败恢复；胶囊与开屏、投币、聊天按 reduced-motion 降级。

Batch 6 已修复（不再列为缺口）：
- 动效 token/收敛：新增 `--clv-duration-page: 240ms`、`--clv-duration-exit: 140ms`、`--clv-stagger-step: 28ms`、`--clv-motion-page/exit` 与功能性循环 token（`--clv-duration-loop-fast/loop/loop-slow/loop-slower`）；分层 CSS 残留 raw 时间/裸 ease/bounce `cubic-bezier`/`will-change:left`/`transition:all` 清零；`scanShimmer` 改 transform 扫光层、`scanIndet` 改 `translateX`、`tip-stage-flash`（box-shadow）与 `tip-brick-impact`（filter）删除/改 transform；`.progress > span` 与 `.scan-bar > span` 改 `scaleX`；3 处 bounce 缓动（`scanPop`/`tip-sheet-in`/`.tip-option` left）统一标准缓动。
- 投币/胶囊：tip/coin 装饰动画压到 `--clv-motion-slow` 420ms（`tip-sheet-in`/`scanPop` 280ms），JS `FX_MS = 460` 同步清理/成功关闭；保留 `busy` 防关闭与结算；`.tip-option` 移除 `will-change`。胶囊点击延迟 300ms → 180ms，跨页颜色恢复 180ms，指示器 180ms 标准 token（width 例外）并移除 `will-change`。
- 新增克制动效：页面进入 `clv-page-enter`（opacity + translateY(6px)，240ms，仅 non-reduced CSS，作用于 `main` 直接子内容）；Feed 卡片错峰 `clv-card-stagger`（280ms + 最多 5×28ms = 420ms，`backwards` + animationend/超时清理）；`.modal`/`.avatar-modal`/`.tip-modal`/`.scan-overlay` 入场（overlay fade + dialog translateY/scale）与 `.is-closing` 退出样式（140ms）；`CLV.modal` 增加退出阶段（`transitionend` + 200ms 兜底、`record.closing` 防重复、`disableExit`、reduced 立即），退出期间保持锁/inert/栈顺序并在完成后恢复焦点；`.reveal` 改为 `:where(html.clv-motion) .reveal` 门控，`CLV.motion` 仅在 ok + IO 时加类、首屏立即显示、实时 reduced 移除观察并全部显示；模板仅在 `.food-card`、`.about-card`、`.doc-section`、`.help-qa` 加 reveal。
- 性能与清理：删除 7 个高置信死 keyframes（`tip-girl-hit`、`tip-brick-hit`、`tip-stage-flash`、`tip-option-hit`、`tip-brick-impact`、`tip-arc-flash`、`tip-bolt-flash`）与 13 个未引用旧类（`tip-stage-brick`、`tip-stage-coins`、`tip-bolt-layer`、`tip-drag-hint`、`tip-cancel`、`tip-btn`、`tip-balance`、`tip-arc`、`chat-live`、`chat-live-dot`、`about-manual`、`doc-table`、`collapsed`），删除前已对模板/JS/Go/plugins 重新 grep；保留 `legal.html` 表格包裹 `.doc-table-wrap`、siteglass `.clv-mp-*` 与 `dina-jz-logo.jpg`。`liquid-glass.js` 桌面 MAX 40 → 24、coarse/窄屏 MAX 12，reduced 不启用指针追踪。
- reduced-motion：`base.css` 全局降级、`.reveal`/`page enter`/卡片错峰/弹层入场退出/扫描与循环动画/胶囊指示器均显式禁用；`CLV.motion` 实时切换立即完成；无 JS/无 IO 时 `.reveal` 不再隐藏。

Batch A1 已完成（方向 A 设计基础层）：
- 字体：自托管 Space Grotesk 可变字重（`web/static/fonts/space-grotesk-latin-var.woff2`，22,288 bytes，`wOF2`；Google Fonts CSS v22 latin 子集）与 `OFL-SpaceGrotesk.txt`（4,495 bytes，OFL 1.1）；`base.css` 顶部 `@font-face`（400 700 / swap / latin unicode-range）；`layout.html` 与 `admin_layout.html` head 仅新增 preload；`tokens.css` 的 `--clv-font` / `--clv-font-display` 首位为 Space Grotesk；无外部字体 CDN。
- 色板/主题：浅色 Periwinkle Pulse（accent `#4f5bff`、accent-hover `#3f4be6`、accent-2 `#6d52ff`、accent-text `#3641c9`、on-accent `#ffffff`、bg `#f4f6ff`、bg-alt `#edf1ff`、card `#ffffff`、text `#11152f`、text-2 `#3f4665`、muted `#5a6180`、border `#e2e6f5`、border-strong `#cfd6ef`、coral `#ff6b6b`、coral-text `#c93b4b`、coral-soft `#fff2f2`、star `#8a90a8` / `#c26a00`、chip 全套）；深色墨蓝（bg `#0a0e20`、bg-alt `#0f1530`、card `#121830`、card-2 `#191f3d`、text `#e9edff`、muted `#98a2c7`、accent `#7c8aff`、accent-2 `#a18cff`、accent-text `#b6c0ff`、on-accent `#0a0e20`、coral `#ff8e8e` / `#ffa0a0` / `rgba(255,142,142,.14)`、star `#7a83a8` / `#f6b24a`、chip `#1a2142` / `#1e2650`）；5 套预设 sakura/mint/ocean/violet/sunset 全部重构为与新中性色/表面协调的浅色皮肤并 AA；`theme-default.css` 同步为 42 变量浅色快照（:where(:root)）；全部旧 `--clv-*` 兼容名保留，新增表面/文本/边框/强调/珊瑚/阴影/发光/圆角/氛围/overlay 语义令牌。
- 背景/排版：`base.css` 的 `body::before` 蓝/紫/珊瑚径向光晕（`clv-atmos-drift` 26s，translate3d/scale）与 `body::after` 44px 极细网格（`clv-atmos-breathe` 32s，仅 opacity），fixed / `z-index: var(--clv-z-below)` / `pointer-events:none`；`body.has-site-bg` 隐藏（A1 时 `body.guest-plain` 也隐藏；Batch A2 已改为访客保留氛围、仅 `--clv-guest-bg` 作底色）；≤640px 关闭动画并降低网格不透明度；reduced-motion 显式 `animation: none !important`；`body { overflow-x: clip }` 作横向保险。body 使用 `--clv-font`，标题/品牌/数字使用 `--clv-font-display`，`::selection` 用 accent/on-accent，细滚动条、`::placeholder`、`accent-color`、裸链接 `--clv-text-link`，保留 font-scale zoom 与 reduced-motion。
- 文档/检查：DESIGN.md 同步全部 224 个 tokens、对比度表与主题表；`frontend-check` 当时 450 项全过（A2 后为 487 项）；`go test -mod=readonly ./...` / `go vet` / `go build` 见交付说明。

Batch A2 已完成（壳层 / 共享组件 / 首页「主信息流 + 右侧栏」）：
- 顶栏/壳层：`layout.html` 顶栏改为 `.topbar-inner`（1100px 内层）+ `.brand` 圆角方形白底 `brand-mark`（新版 DINA logo，`favicon-192x192.png`，32px，移动 30px，`object-fit: contain`）；搜索框 40px 胶囊 + 蓝紫 focus 光环；`nav-quick` 加单色图标；`.topbar-guide` / `.nav-msg` / `登录` / `注册` / 头像统一圆角/渐变/图标语言；未读 `.nav-badge` 改珊瑚 `--clv-coral-text` 底 + `--clv-on-accent` 字（浅 4.99 / 深 9.84，AA）。顶栏 sticky 半透明玻璃（blur 18 / saturate 1.45 / 细底边 / 轻阴影）；`liquid-glass.css` 仅给非 `.topbar` 宿主补 `position: relative`，保持 `.topbar` sticky；`.lg-layer` 浅色 `rgba(244,246,255,.56)` + 长春花环、深色 `rgba(18,24,48,.64)` + 靛蓝环，`.lg-shine` 过渡改 opacity token。≤640 顶栏两行（首行品牌+手册/私信/登录/注册，次行全宽搜索；不再隐藏 `.guest-btn`），360/320 不溢出。notice-bar/app-recommend 新表面圆角 16–18 + 阴影；notice 关闭 44px；skip-link 渐变；footer 1100px 对齐；`.container` 在 `body[data-page="pg_index"]` 放宽至 1168px（内容 1120）。
- 胶囊 / FAB / 开屏：`.capsule-nav` 20px blur 玻璃 + 细环 + `--clv-shadow-float`；`.capsule-indicator`/激活项渐变端点沿用 accent→accent-2（浅 4.91/4.88、深 6.33/7.03，AA）；保留 capsule.js 的 width/transform 逻辑与 180ms token。FAB 渐变 + `--clv-glow-accent` + hover 抬升/active 缩放；safe-area 与胶囊高度保留。开屏保留 `#site-splash` / role=img / `img`（splash.webp），背景改 `--clv-bg` + 三层氛围径向渐变 + 44px 网格，底部 `splash-wordmark`（站点名 + DINA-jz）与 3px 循环加载条（`--clv-duration-loop`，reduced 关闭）；自动隐藏/sessionStorage/法务与手册页不显示保持不变。
- 音乐插件避让（仅 CSS）：线上真实类 `.clv-mp-fab`（固定按钮，≤560 会自移底部右侧）与 `.clv-mpf`（歌词面板，JS 写内联 left/top）；`body.has-capsule-nav` 下用 `!important` 将 `.clv-mpf` 锚定为 `right:16px / bottom:calc(172px + safe-area)`（≥641 为 bottom 160px / max-height dvh 限制），手机把 `.clv-mp-fab` 移到左下 `left:12px / bottom:calc(92px + safe-area)`，≥641 回到右上 `top:calc(68px + safe-area)`；播放失败提示 `.clv-mpfail` 也抬到 `bottom:calc(160px + safe-area)`。Playwright 实测 1440/1025/1024/640/561/390/360 均不与胶囊/FAB 重叠（面板固定避让，拖动定位被覆盖属有意取舍）；不改插件 JS。
- 共享组件：按钮（`.btn` 42px/12px 圆角、primary 渐变 + hover brightness(1.04)（白字仍 ≥4.69:1）+ 抬升/active、ghost/soft/danger/icon-btn/mini-btn/block）；表单（44px 输入、12px 圆角、蓝紫 focus 光环、hover/disabled、checkbox/radio accent、select 纯 CSS V 形箭头、file 按钮、drop-zone 18px 虚线 + 蓝紫纹理）；卡片 `.card` 18px / `--clv-shadow-card` / 16px 内距；`.table-card` / `.modal-box` / `.avatar-dialog` / `.toast` / `.progress` / `.pager` / `.prefs-options` / `.tag` / `.post-badge` / `summary` 统一 token。`.empty-state` 与 `.feed-skeleton-card` 改蓝紫纹理新表面；`.food-card` 18px 圆角，`.food-card-cover.no-image` 改双径向蓝紫渐变 + 虚线边（旧粉色占位清零）。
- 信息流 `.post-card`（feed.js 未改，纯 CSS）：18px 圆角、16px 内距、`--clv-shadow-card`、hover translateY(-3px) + float 阴影；头像 36px、昵称/时间同一行 wrap、`# topic` 改 soft 蓝紫（`--clv-accent-soft` 底 + `--clv-accent-text` 字，6.47 / 7.55，AA）；正文 15.5px / 1.7；媒体 14px 圆角 + 轻阴影；操作条细分隔线，`.act` 胶囊 hover 蓝紫，已赞/已投币改珊瑚 `--clv-coral-text`；评论预览改 `--clv-accent-soft` 面 + 细边。保留 feed.js 的 cardEl DOM、hooks、data-* 与全部交互。
- 首页：`front.html` 的 `pg_index` 用 `.home-layout` 包裹 `.home-main`（保留 `h1.sr-only`、`.page-head`、`.topic-bar[data-total]`、`#topic-chips`、`#topic-toggle`、`#masonry[data-topic]`、`#load-state`、`#sentinel`）与 `<aside class="home-side" aria-label="社区侧栏">`。侧栏：热门话题（`{{if .topicsTop}}`，无话题省略；`.side-topic` 独立 class，不占 `#topic-chips`）→ 快捷入口（`/food` `/tasks` `/chat` `/schools` `/manual` `/about`，44px 行 + 单色 SVG）→ 品牌卡（`{{.site}}` / 校园社区 / `v{{.clvVersion}}` / DINA-jz，链到 `/about`，accent→accent-2 渐变 + on-accent 全文对比；无虚构统计）。布局：`.home-layout` max 1120、`grid minmax(0,1fr) 280px`、gap 28（≥1025）；`.home-main` min-width 0 / max-width 800；≤1024 单列、`.home-side` display:none、主列居中；≥1025 `.home-side` sticky `top: calc(78px + env(safe-area-inset-top))`（顶栏 61px + 16px ≈ 78）；侧栏卡 20px 圆角、间距 16；`.side-title` 无 uppercase 小眉毛/装饰竖线。主题预设/深色/auto 全部走令牌自然切换。
- 氛围/访客：`base.css` 不再让 `body.guest-plain` 隐藏 `body::before/::after`，只保留 `--clv-guest-bg` 底色；`body.has-site-bg` 仍隐藏氛围并显示自定义背景；`body` 的 `overflow-x: clip` 与 `z-below` 固定层保证不产生横向滚动。
- 对比度关键值（2026 审计）：浅色白字/主按钮 accent 4.91、accent-2 4.88；深色墨字 6.33 / 7.03；未读徽标 on-accent/coral-text 4.99（浅）/ 9.84（深）；soft 蓝紫面 accent-text 6.47（浅）/ 7.55（深）、text-2 7.85 / 8.21；顶栏/胶囊玻璃（card 74%）muted 5.96 / 7.13；liquid-glass（雾白 56% / 墨蓝 64%）muted 5.63 / 7.20；危险按钮 danger-text/card 5.46 / 8.71。全部 ≥4.5。
- 文档/检查：`frontend-check.mjs` 增加 A2 检查（顶栏品牌/两层容器/移动重排/玻璃、胶囊/FAB、notice/推荐条/页脚、开屏、共享组件、post-card、首页结构与断点、侧栏、音乐插件避让、liquid-glass、旧粉清零、访客氛围与关键对比度），总项 487 项全部通过；`go test -mod=readonly ./...` / `go vet` / `go build` 通过（见交付说明）。

仍属后续批次 / 遗留候选：
- 评论 `comment_item` 局部模板因顶层/楼中楼 DOM 不一致暂不抽离（见 §13.1）。
- 投币浮层历史 ≤600px 小屏微调保留（本批未调整该断点）。
- v2.5.0 标志资产：`web/static/logo-dina.png` 为新版 DINA 标志（边缘泛洪去白底，保留人物内部白色，1024×1024）；`favicon-16/32/192x192.png`、`favicon.ico`、`apple-touch-icon.png`（180，浅底防 iOS 黑角）与 `assets/dina-jz-logo-github.png`（512）均由此生成；`dina-jz-logo.jpg` / `dina-jz-logo-horizontal.png` 作为旧引用兼容副本同步更新为新标；关于页使用 `logo-dina.png`。品牌徽章（顶栏 `.brand-mark`、侧栏/后台 `.side-brand-mark`、登录 `.auth-mark`、App 推荐 `.app-recommend-icon`、下载按钮图标）统一为圆角方形白底 + `object-fit: contain`，不再用圆形裁切。
- `.scan-card::before` 顶部 4px 流光彩条为既有 AI 扫描加载指示（本批改为静态轨道 + `::after` transform 扫光层；reduced-motion 下动画关闭），按「不重做既有扫描视觉」保留并记录为设计 hook `side-tab` 的例外；`pages.css` 的 `.help-paper blockquote` 左侧 3px 引用线同样按既有文档排版保留（Batch 6 已复核并执行 `hooks ignore-value side-tab '*' --file web/static/css/pages.css` 记录到 `.impeccable/config.local.json`（本地忽略），原因同本条）。
- `install.html` 的 `#install-err`（`pages/misc.js` 动态填充）不在 Batch 5 可编辑模板边界内，尚未补 `role="alert"`，留待后续批次授权后补。
- impeccable detect（Batch 5 复核，`web/templates web/static/css` 只读）：`front.html` 两处预览 `<img>` 缺 `src` 的 `broken-image` 已用透明占位 `src` 修复；`layout.html`/`admin_layout.html` 的 `dark-glow` 实为 `<meta name="theme-color" content="#ff7ba9">`（非阴影，且品牌粉为有意识别）；`components.css` `.scan-card::before` 与 `pages.css` `blockquote` 的 `side-tab` 见上条例外；Batch 6 已修复 `bounce-easing` 3 处，`repeating-stripes-gradient` 仅余 `.admin-bg-preview.is-empty` 的空态斜纹静态背景（非动效，保留）。
- 品牌彩色光晕（`.fab`、`.chat-send`、`.capsule-indicator` 等）为有意保留的品牌识别（设计 hook dark-glow 例外），不做视觉重设计。
- 自定义主题在 dark/auto 深色/彩色预设下若只写 `:root` 变量，会因优先级被内置主题覆盖（既有行为；需写对应 `html[data-clv-theme]` 选择器）。
- Batch A2 已迁移：`layout.html` 的 `theme-color` 改为 `#f4f6ff`（浅）/ `#0a0e20`（深）双 meta；topbar / capsule / fab / notice / 推荐条 / 页脚 / 开屏 / 共享组件 / 首页信息流与侧栏已用新令牌，`layout.css` / `components.css` / `pages.css`(home/food) / `liquid-glass.css` 旧粉色默认值清零；`components.css` 内 `.card-styles button[data-style="aurora"]` 改用 accent 渐变（其余 sakura/sunset 等为用户可选预设，保留）。仍待 C1 / C2：其它页面（详情/聊天/关于/手册/后台等）的专属视觉、`admin.css` 与 Go 侧 favicon/manifest 的旧粉 `theme_color`。
- `--clv-on-accent` 已改为浅色白字 / 深色墨字；已复查 22 处组件引用，绝大多数位于 `--clv-accent` / 渐变强调面（安全）；如 A2 / C1 发现个别与 `--clv-card` 搭配的错配，按组件修正。
- impeccable hook（Batch A1，最终复核）：
  - `overused-font` Space Grotesk：方向 A 已确认的品牌展示字体，按 hook 建议以 value 精确忽略（`.impeccable/config.local.json`，本地不入库）。
  - `marquee`（`.skeleton::after`、`.scan-card::after`、`.scan-bar > span::after/.indeterminate`）：功能型加载/进度循环，不是自动滚动内容；位于 `components.css`/`pages.css`（A1 边界外），DESIGN.md §11 已记录且 reduced-motion 关闭；对 `layout.html` / `admin_layout.html` 作用域忽略。
  - `dark-glow #11152f`：真实问题已修 —— 深色阴影令牌（`--clv-shadow-xs/md/lg/xl`）与浅色阴影统一改为中性黑 `rgba(0,0,0,…)`，避免深底彩色模糊阴影。
  - `dark-glow #ff7ba9`：来自既有 `.fab` 品牌粉投影（`layout.css:204`，A1 边界外，§17 已记录为有意品牌识别），A2/C1 统一迁移到 `--clv-glow-accent`；因 dark-glow 无可提取 value，按 hook 规范以 `dark-glow=*` + `--file layout.html / admin_layout.html` 作用域忽略（local 配置），A1 新阴影令牌全部为中性黑（#11152f 问题已修）。
  - 仍留 `low-contrast`（`layout.html` line 115 `.btn-primary`）：检测器把 `.btn` 基类 `background: var(--clv-border)` 当作 `.btn-primary` 背景，未解析其 `linear-gradient(var(--clv-accent), var(--clv-accent-2))`；实际白字对 #4f5bff 4.91:1 / 对 #6d52ff 4.88:1，AA 达标（`components.css` 不在 A1 边界）。未用 wildcard 忽略，避免掩盖未来真实对比度问题。

## v2.5.0 视觉降噪修订（Calm Pass）

用户反馈「快捷入口无法滑动，观感太过浮夸」后的收敛修订；保留方向 A 蓝紫主色、DINA 新 logo、Space Grotesk 与首页「主信息流 + 右侧栏」结构。

- **背景**：移除极细网格（`--clv-atmos-grid` 设为透明）并关闭 `clv-atmos-drift` / `clv-atmos-breathe` 动画（原 26s / 32s 令牌保留兼容），仅保留极淡静态顶部微光；`prefers-reduced-motion` 与 `body.has-site-bg` 行为不变。
- **渐变收平**：`--clv-gradient-accent` 统一为同色主色渐变；全站 32 处 `accent→accent-2` 强渐变（按钮、胶囊指示器、FAB、头像、聊天/消息自己气泡、步骤点、封面、后台激活项等）收平为主色/纯色。主按钮 hover 仅变为 `--clv-accent-hover`，不再位移或发光。
- **表面与阴影**：`--clv-shadow-*` 与 `--clv-glow-*` 收紧为低对比中性阴影；`.card` / `.post-card` / `.table-card` / `.side-card` 圆角 18–20px → 14px、无 hover 抬升；顶栏 94% 近实心 + 8px blur、无重阴影；胶囊 94% + 10px blur；`liquid-glass.css` 浅/深 `.lg-layer` 改 92% 近实心、`.lg-shine` opacity 0。
- **首页侧栏**：`≥1025px` `.home-side` 增加 `max-height: calc(100dvh - 94px - env(safe-area-inset-top))`、`overflow-y: auto`、`overscroll-behavior: contain`；热门话题列表 `max-height: 238px` 内部滚动；快捷入口保持 44px 行高但图标去除色块，品牌/站点卡由蓝紫渐变卡改为普通浅色卡（`--clv-card` + 细边）。1366×768 下快捷入口完整可见，矮屏可滚动到达品牌卡。
- **前台/后台收平**：认证卡、详情卡、个人封面（`data-style` 改低饱和浅色）、聊天气泡/跳转、必吃榜 hero、关于页按钮去掉强渐变/光晕；后台侧栏去径向光晕、激活项平面主色、统计卡去渐变/去 hover 抬升/数字统一墨色、表头纯色、登录卡平面。
- **校验**：`scripts/frontend-check.mjs` 更新为降噪版断言并新增侧栏滚动、全站无强渐变、后台收平检查（501 项）。

# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- 校园社区成员：访客、注册用户（发帖、评论、聊天、投币、必吃榜等）与站点管理员。
- 管理员按权限组工作；备份恢复、数据迁移、更新、插件安装/启用、超级管理员管理、更新源与 `site_url` 修改仅限超级管理员（`role=super`）。
- 未确认：具体学校/校区、用户规模、年龄段构成、是否需要家长或教师角色；仓库内没有用户调研、画像或访问统计。

## Product Purpose

面向校园社区的轻量级内容与互动站点（“校园墙”）。提供发帖、图片/视频、评论与楼中楼、点赞、关注、收藏、搜索、私信、公共聊天室、必吃榜、等级经验、任务与徽章、硬币投币、邮件通知、站内投票、校际榜、校园认证、开屏画面、用户协议/隐私政策/使用手册等能力。

未确认：产品的量化成功指标、运营目标与内容治理策略细节。

## Positioning

基于 ClearLove 2.0（MIT）二次开发的校园墙定制版，以 Go 单可执行文件部署：模板、CSS、JS、图片通过 `embed` 内嵌，无需 Node.js、PHP 或额外静态文件服务器；支持 SQLite（默认）/ MySQL、插件系统（声明式与应用型）、自定义主题（`/theme.css`）以及复用网站页面与素材的原生 Android WebView 客户端。

## Operating Context

- 部署：编译为单二进制后运行；默认端口 `16868`，可用 `PORT`、`CLEARLOVE_DATA_DIR`、`CLEARLOVE_UPLOAD_DIR` 覆盖；生产环境建议 Nginx/Caddy 反向代理 + HTTPS、systemd/supervisor 守护、定期备份 `data/` 与 `uploads/`。
- 数据：配置在 `data/config.json`；默认 SQLite 数据库 `data/clearlove.db`；上传目录 `uploads/`；首次访问 `/install` 完成安装，首次启动打印一次性安装令牌。
- 集成：SMTP 邮件通知、OpenAI 兼容接口的 AI 审核（`ai_base` 只填 Base URL；启用配置保存前会做最小对话校验；`ai_precheck_fail` 默认 `closed`）、可选 CDN 前缀、可选 ffmpeg 视频转码、多实例共享限流。
- 客户端：PWA（离线缓存、浏览器通知）、RSS、分享海报、Open Graph；`android/` 为不依赖 AndroidX/Google 服务的原生 WebView 客户端，直接加载 `https://jz-wall.top`，内置本地缓存、离线查看与系统通知轮询。
- 插件与主题：插件运行在进程内；主题以 `data/themes/<主题名>/theme.json + style.css` 安装，`ThemeCSS` 输出 `/theme.css` 并应用 `filter.theme.css` 过滤点。

## Capabilities and Constraints

- 技术栈：Go 1.27.4+、`html/template` + `embed`、原生 CSS/JS（无前端构建、无 package.json）、SQLite/MySQL；CGO 关闭即可编译。
- 仓库结构：`main.go`（入口/路由/安装/启动）、`internal/`（handlers/models/database/middleware/mailer/notify/plugin 等）、`web/templates`、`web/static`、`plugins/`、`docs/`、`android/`。
- 版本：站点 v2.5.0；Android App 1.0.4（README）。
- 插件：声明式（html 注入 / filter 内容过滤 / http 事件 Webhook / guard 发帖守卫 / badge 帖子标识）与应用型（`kind=app`，脚本注册路由 / 数据表 / 后台菜单 / 定时任务）；支持模板覆盖与 `filter.theme.css`。
- 主题：后台“网站设置 → 主题管理”切换；内置主题 `default` 不可删除；支持自定义主题 CSS 变量换肤、直接选择器覆盖与自定义背景图。
- 管理员权限边界：下载/恢复备份、旧版数据迁移、一键自更新、上传/安装/启用/重载插件、创建或删除超级管理员、修改 `update_url`/更新公钥/`site_url` 仅限 `role=super`。
- 当前（v2.5.0 视觉焕新）确认约束：采用方向 A「晨雾蓝紫 Periwinkle Pulse」、新版 DINA 标志（去白底透明 PNG，圆角方形白底徽章承载）、自托管 Space Grotesk、氛围背景与首页「主信息流 + 右侧栏」；全站与后台统一新视觉；保留全部 7 主题（light/dark/auto/sakura/mint/ocean/violet/sunset）与后台深色；不引入新依赖/构建工具/SPA；保留 `--clv-*` 兼容变量、`window.CLV`、`pg_*` 模板名、`/theme.css`、插件 `filter.theme.css`、DOM id；交互动效遵守 100–500ms、transform/opacity 与 prefers-reduced-motion。
- 历史（v2.4.2 前端基础层）：当时仅修复一致性与无障碍、不改变品牌与布局的约束已被 v2.5.0 取代。
- 未确认：正式浏览器支持矩阵、性能预算、国际化范围（README 仅称“轻量中英双语”）、后续版本路线图。

## Brand Commitments

- 名称与标识：姜中Pulse校园墙 2.0 / jz-pulse2.0；仓库含 `assets/dina-jz-logo-github.png`、`web/static/dina-jz-logo*` 等标识素材；站点 `https://jz-wall.top`，仓库 `https://github.com/arona-awa/jz-pulse2.0`。
- 开源归属：上游 ClearLove 2.0（MIT，作者 fqh），保留 `LICENSE` 与 `NOTICE`。
- 视觉承诺（本轮确认）：保留现有粉紫品牌与整体布局；只做一致性与无障碍修复，不做明显视觉改造。
- 兼容承诺：主题机制、CSS 变量名、模板名与插件扩展点属于对外契约，不应在未确认时破坏。

## Evidence on Hand

- 文档：`README.md`、`Update Notes.md`、`docs/THEME.md`、`docs/FEATURES-V2.md`、`docs/PLUGIN.md`、`docs/PLUGIN-APP.md`、`docs/PLUGIN-DECLARATIVE.md`、`docs/PLUGIN-V3.md`、`android/README.md`。
- 实现：`main.go`、`internal/`、`web/templates/*.html`、`web/static/*`（app.css、app.js、chat.js、liquid-glass.*、theme-default.css）、`plugins/` 示例、`android/` 客户端源码与测试。
- 本阶段新增：`PRODUCT.md`、`DESIGN.md`、`web/static/css/tokens.css`、`web/static/css/themes.css`、`scripts/frontend-check.mjs`。
- 仓库明确不包含：真实用户数据、生产数据库、上传内容、SMTP/AI 密钥、服务器配置。
- 未发现：用户访谈、案例、媒体评测、定价或可用于宣传的第三方数据；不得编造。

## Product Principles

1. 校园社区优先：内容发布、互动与轻量社交是核心路径，功能取舍以社区日常使用为准。
2. 轻量单二进制：优先复用 Go 标准库与内嵌资源，不新增运行时或前端构建链。
3. 契约稳定：主题、插件、模板与静态资源 URL 的既有扩展方式保持兼容，改动以增量、可回退为原则。
4. 安全边界清晰：高风险后台操作限定超级管理员；备份与密钥等同服务器凭据对待。
5. 无障碍与一致性优先于装饰性改造：在不改变品牌与布局的前提下修复对比度、焦点、触控与深色覆盖问题。

## Accessibility & Inclusion

- 目标标准：WCAG 2.1 AA 文本对比度（正文 ≥4.5:1，大号文字 ≥3:1），键盘可见焦点（`:focus-visible`，2px 焦点环 + 2px offset）。
- 触控：触屏/手机交互目标 ≥44×44 CSS px；桌面密集控件最低 36px（存量偏差在后续批次统一）。
- 响应式：三端断点约定为手机 ≤640px、平板 641–1024px、桌面 ≥1025px（存量媒体查询迁移在后续批次）。
- 动效：交互过渡 100–500ms、标准缓动 `cubic-bezier(0.22, 1, 0.36, 1)`、只动 `transform`/`opacity`；必须响应 `prefers-reduced-motion: reduce`。
- 已知存量缺口：部分 11px 等级徽标、`.form-err` 配色、Liquid Glass 光效与部分组件硬编码色尚未达到 AA，将在 Batch 2 逐项修复并在 DESIGN.md 记录。

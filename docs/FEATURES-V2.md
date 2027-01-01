# v2 社区功能与运维能力

本文档汇总 2026-11 版本新增的社区、内容管理、运维与安全能力。

## 1. 评论区

- 游标分页：`GET /api/v1/posts/{id}/comments?before=<cursor>&limit=20`
- 一级楼中楼：评论提交增加 `parent_id`；回复的回复自动收敛到同一顶层评论。
- `@昵称` 提醒：评论内容中的 `@用户名` 会给对方写入 `mention` 事件。
- 前台详情页支持「加载更早评论」与「回复」按钮。

## 2. 关注 / 收藏 / 搜索

| 能力 | 接口 |
| --- | --- |
| 关注/取关 | `POST /api/v1/users/{id}/follow` |
| 收藏/取消 | `POST /api/v1/posts/{id}/favorite` |
| 我的收藏 | `GET /favorites` |
| 搜索 | `GET /search?q=`、`GET /api/v1/search?q=` |
| 专题 | `GET /topic/{name}` |

- 话题按帖子热度降序排列（同热度按 ID 升序）；首页首屏展示热度前 10 的话题，当前话题始终保留。
- 帖子编辑：`GET/POST /post/{id}/edit` 支持修改内容与话题，并可勾选删除旧图片/视频或追加新图片。

## 3. 私信

- 会话列表：`GET /messages`
- 会话详情：`GET /messages/{用户ID}`
- 发送：`POST /messages/{用户ID}`（登录、CSRF、每分钟 30 条限流）
- 私信会写入 `message` 事件，供 Android 客户端与浏览器通知使用。

## 4. 任务 / 徽章

- 任务中心：`GET /tasks`（每日登录、发帖、点赞、评论）
- 徽章墙：等级、校园认证、活跃创作者、人气作者 + 用户徽章

## 5. 校园认证 / 校际榜 / 投票

- 用户填写学校：`POST /profile/school`
- 管理员认证：`POST /admin/users/school`
- 校际榜：`GET /schools`
- 投票：`GET /poll`、`POST /poll/vote`
- 管理员发起/结束投票：`/admin/notices`（`op=poll_create` / `poll_close`）

## 6. PWA / 通知 / 分享

- `GET /manifest.webmanifest`、`GET /sw.js`
- 个人设置中可开启浏览器通知（页面打开时轮询事件并弹出系统通知）。
- RSS：`GET /feed.xml`
- 分享海报：`GET /post/{id}/poster.svg`
- Open Graph 元信息自动注入帖子详情页。
- 用户可在个人设置切换 `中文 / English (beta)`，导航与登录注册等核心文案会切换。
- 独立设置页：`GET /settings`（未登录跳转登录）；个人背景：`GET /api/v1/me/background`、`POST /api/v1/me/background`、`POST /api/v1/me/background/delete`。背景仅登录用户可设、仅本人可见，保存在私有目录 `data/userbg/`。
- 未登录访客固定浅色主题且不显示站点背景；登录用户优先使用个人背景，否则回退后台全站背景。

## 7. 后台内容中枢

| 页面 | 权限组 |
| --- | --- |
| `/admin/comments` 评论管理 | posts |
| `/admin/chat` 聊天管理 | posts |
| `/admin/food` 必吃榜管理（含 `/admin/food/edit`、`/admin/food/update` 编辑店铺） | posts |
| `/admin/bans` 封禁管理（期限/解除） | users |
| `/admin/audit` 审计日志 | admins |
| `/admin/backup` 备份恢复 | 仅超级管理员（备份含会话密钥） |
| `/admin/migrate` 旧版迁移 | 仅超级管理员 |
| `/admin/update` 一键更新 | 仅超级管理员 |

插件上传/安装/启用、应用型插件重载与配置同样仅限超级管理员。
关键管理操作会写入 `audit_logs`。

## 8. 备份 / 恢复

- 下载：`GET /admin/backup/download`
  - SQLite：数据库 + `config.json` + `uploads/` 打包为 zip；
  - MySQL：调用 `mysqldump` 生成 `database.sql`。
- 恢复：
  - SQLite：后台上传 zip → 校验 → 停服执行
    `./clearlove restore data/pending-restore.zip` → 启动服务；
  - MySQL：使用 `mysql < database.sql`。

## 9. 媒体与 CDN

- 上传媒体写入 `media_uploads` 归属表；API 发帖只能挂载当前账号上传且未绑定的媒体。
- 帖子编辑支持媒体增删：`del_media` 删除已挂载媒体（同步清理 `media_uploads` 与文件），`images` 追加新图片（最多 15 个）。
- 后台可配置 `cdn_base`，`/uploads/` 请求自动 301 到 CDN。
- 后台可开启视频转码：服务器安装 `ffmpeg` 后，上传视频转为 720p H.264 MP4。

## 10. 多实例与供应链

- `CLEARLOVE_SHARED_RATE_LIMIT=1`：登录、评论、验证码等限流使用 `rate_limits` 表共享。
- 设置缓存 60 秒 TTL，多实例修改设置可在一分钟内生效。
- 后台可配置 `update_pubkey`（Ed25519 公钥十六进制）；配置后一键更新必须通过
  `sha256:<hex>` 签名校验。
- `CLEARLOVE_INSTALL_TOKEN`：未安装实例的安装向导令牌。
- 插件 `settings.secret` 权限：允许读取 SMTP 密码 / AI Key 等敏感设置。

## 11. 环境变量

| 变量 | 说明 |
| --- | --- |
| `CLEARLOVE_DATA_DIR` | 数据目录 |
| `CLEARLOVE_UPLOAD_DIR` | 上传目录 |
| `CLEARLOVE_TRUSTED_PROXIES` | 可信代理 IP/CIDR（逗号分隔） |
| `CLEARLOVE_INSTALL_TOKEN` | 一次性安装令牌 |
| `CLEARLOVE_SHARED_RATE_LIMIT` | `1` 启用数据库共享限流 |
| `PORT` / `CLEARLOVE_PORT` | 监听端口 |

## 12. 法律与帮助页面

| 页面 | 路由 | 模板 | 说明 |
| --- | --- | --- | --- |
| 用户协议 | `GET /terms` | `pg_terms` | 服务内容、账号、行为规范、内容授权、虚拟权益、必吃榜、聊天/私信/邮件、违规申诉、未成年人条款等 |
| 隐私政策 | `GET /privacy` | `pg_privacy` | 信息收集分类、使用目的与依据、匿名与安全记录、Cookie/本地存储、委托处理与共享、存储与安全、用户权利、儿童保护 |
| 儿童隐私政策 | `GET /child-privacy` | `pg_child_privacy` | 适用于未满 14 周岁儿童；如实说明当前无独立监护人身份验证/在线同意系统，列明监护人同意方式与权利 |
| 使用手册 | `GET /manual` | `pg_manual` | 当前版本功能说明、等级/硬币规则、设置、必吃榜、PWA/Android App、常见问题；入口位于顶部导航 |

- 页面处理函数位于 `internal/handlers/legal.go`（`TermsPage`、`PrivacyPage`、`ChildPrivacyPage`、`ManualPage`），由 `layout.html` 渲染。
- 使用手册保留 `#coin` 锚点（投币面板“如何获取硬币”链接），并提供 `#terms`、`#privacy`、`#child-privacy` 章节锚点。
- 关于页不再提供使用手册入口；登录/注册页提示框链接至《用户协议》《隐私政策》《儿童隐私政策》。

## 13. 聚合登录（微信、QQ、支付宝、GitHub、谷歌、抖音、微软）

使用素颜聚合登录（https://u.suyanw.cn/），只填写素颜签发的凭据。新绑定以 `suyan:` 前缀隔离，旧平台用户须先用密码登录并验证邮箱，再重新绑定。

支持第三方聚合登录与注册（微信、QQ、支付宝、GitHub、谷歌、抖音、微软），账号密码登录/注册保持原有行为。第三方接口基于 `connect.php`：
`act=login` 获取授权地址、`act=callback` 用一次性 `code` 换取用户信息；`access_token` 仅在本次回调内存中使用，不落库。

### 路由

| 路由 | 说明 |
| --- | --- |
| `GET /oauth/login?type=qq\|wx\|alipay\|github\|google\|douyin\|microsoft&next=/path` | 发起 OAuth 登录，302 跳转到第三方授权页 |
| `GET /oauth/bind?type=qq\|wx\|alipay\|github\|google\|douyin\|microsoft` | 已登录且邮箱已验证的用户发起第三方绑定 |
| `GET /oauth/callback` | 第三方授权回调（校验 state，查询/建立绑定） |
| `GET /oauth/complete` | 首次 OAuth 登录且未绑定账号时，填写用户名和密码（表单 `pg_oauth_complete`） |
| `POST /oauth/complete` | 创建账号（占位邮箱、`email_verified=0`）并绑定第三方身份后登录 |
| `POST /profile/email/code` | 个人主页发送邮箱验证码（JSON/AJAX，需登录） |
| `POST /profile/email` | 提交邮箱验证码完成邮箱绑定/更换（表单，需登录） |

网页版 OAuth 均为当前窗口 302 跳转；App 版复用标准 GET 流程与回调。

### 后台配置项（settings）

| Key | 说明 |
| --- | --- |
| `suyan_appid` | 聚合登录 AppID（与 `suyan_appkey` 同时非空才启用 OAuth） |
| `suyan_appkey` | 聚合登录 AppKey；后台设置页永不回显（只传 `oauthKeySet`），留空保持原值，`suyan_appkey_clear=1` 清除 |
| `suyan_apiurl` | API 基础地址，空则默认 `https://u.suyanw.cn/`；必须为合法 HTTPS 外网地址（`util.SecureRemoteURL`） |
| `oauth_callback` | 回调地址，可空；空则按后台 `site_url` 派生为 `<site_url>/oauth/callback`（生产 `https://jz-wall.top/oauth/callback`），非空必须为合法 HTTPS URL |

凭据只从 settings 读取，代码/仓库不写死任何 appid/appkey。修改 `suyan_apiurl` 时若未重新输入 `suyan_appkey` 且未勾选清除，保存会被拒绝（防止把已保存的 AppKey 发送到攻击者服务器）；请求错误日志与重定向均不输出 appkey 或含 appkey 的 URL，HTTP 客户端不跟随第三方重定向。

### 注册 / 登录 / 绑定规则

- **首次 OAuth 登录且未绑定账号**：无需邮箱。跳转 `/oauth/complete` 设置**用户名和密码**后创建账号；注册表单不含邮箱字段。
  - 账号邮箱为占位邮箱 `oauth-<provider>-<sha256 前缀>@oauth.local`（唯一、长度 ≤128），`email_verified=0`。
  - 创建成功即登录（写入会话与 CSRF 轮换、触发 `user_registered`）；用户名规则与账号密码注册一致。
- **已绑定账号的 OAuth 登录**：校验用户 `status=1`、插件 `filter.auth.login`，发放每日登录经验并写入 30 天会话，跳转回发起时的安全 `next`（默认 `/`）。
- **账号密码登录**：OAuth 注册的账号同样设置了密码，可继续使用用户名 + 密码登录。
- **绑定第三方（第三方账号）**：仅「已登录且邮箱已验证（`email_verified=1`）」的用户允许；服务端在发起（`/oauth/bind`）和回调（`/oauth/callback`）两处都会重新校验 `status=1` 与 `email_verified=1`，未验证直接重定向 `#account-bind` 提示先验证邮箱。同一 provider 已绑定当前用户（同一 `social_uid`）幂等成功；`social_uid` 已绑定其他账号时拒绝并提示「该 第三方账号已绑定其他账号」。
- **注册开关**：关闭注册（`allow_register != 1`）时，未绑定的第三方登录不能注册，提示使用账号密码登录。

### 邮箱验证要求

- OAuth 注册用户可在个人主页绑定真实邮箱：`POST /profile/email/code` 发送 6 位验证码（写入 `verifications` 表，10 分钟有效，复用注册验证码的 5 次错误锁定/发码限流逻辑），`POST /profile/email` 校验后 `UPDATE users SET email=?, email_verified=1`，成功跳转 `?ok=email#account-bind`。
- 绑定邮箱必须：格式合法、长度 ≤128、不能是 `@oauth.local` 占位邮箱、不能被其他账号占用；已通过验证的用户更换邮箱同样需要验证码。
- 账号密码注册：SMTP 已配置且验证码通过时 `email_verified=1`；未配置 SMTP 时 `email_verified=0`。
- 历史账号迁移：`users.email_verified` 列**首次新增**时，将非空且非 `@oauth.local` 占位邮箱的历史账号一次性回填为 `1`；后续启动不再回填，避免无 SMTP 注册的未验证账号被误标。

### 数据表

- `users` 新增 `email_verified`（新库建表直接包含，旧库通过 `ALTER TABLE` 升级并一次性回填）。
- 新表 `oauth_identities`：`id`、`user_id`、`provider`（新记录为 suyan:渠道代码）、`social_uid`、`nickname`、`avatar`、`created_at`，唯一约束 `(provider, social_uid)` 与 `(user_id, provider)`；不保存 access_token。
- 后台用户管理列表中 `@oauth.local` 占位邮箱显示为空；公开个人主页不暴露邮箱与绑定信息。个人主页/设置页对本人提供 `account`（`Email`/`EmailVerified`/`Methods`/`Bound`/`OAuthEnabled`/`SMTPConfigured`）与 `accountNotice`（`ok=email|bind-<渠道代码>` 对应文案）数据。

### 安全说明

- state 与 pending 均为 HMAC-SHA256（`config.Cfg.Secret`）签名 Cookie：`HttpOnly`、`SameSite=Lax`、HTTPS 时 `Secure`、`Path=/oauth`；state 10 分钟、pending 15 分钟有效，回调时校验签名、过期时间、`state` 一致、`type` 一致，state Cookie 一次性使用后清除。
- 第三方返回的登录 URL 必须是合法 HTTPS（带 host、无 userinfo/CRLF）；回调头像仅接受 http/https 且截断到 255 字节，昵称去除控制字符并截断到 128 字符。
- 邮箱验证码发送与校验有用户/IP/邮箱限流及 5 次错误锁定；`@oauth.local` 占位邮箱禁止被用户填写绑定。
- appkey 只存在后台 settings，设置页不回显、不给模板；日志与重定向不包含 appkey 或含 appkey 的 URL；第三方请求使用带超时的 HTTP 客户端且不跟随重定向。

## 发帖 AI 润色（v2.4.7）

后台「AI 设置」位于 `/admin/ai`，需要网站设置权限。输入支持 Chat Completions 的 HTTPS 基础地址、模型名和密钥，可先点「检查连接」再启用并保存。测试使用当前表单发送一条短消息，不保存设置。留空密钥会沿用同一地址的已存密钥。更换地址须重新输入密钥。

发帖润色使用独立设置 `polish_config`，不会读取审核配置。旧版「AI 语句美化」插件应先停用，以免出现两个入口。只有点击润色时才提交正文。返回结果先在本地预览，保存内容不会发布帖子，取消会恢复原文。提供商未返回百分比时使用动态等待条。

`POST /compose/polish` 继承发帖登录和封禁限制。后台配置保存与连接检查分别使用 `POST /admin/ai` 和 `POST /admin/ai/test`，三个请求都需要 CSRF 令牌。

## 审核与封禁复核（v2.4.8）

在「AI 设置 → 审核与巡查」管理审核接口和策略，保存时不改动润色配置。新版本忽略旧的 `ai_auto_ban` 设置。预审仍可拒绝发布，巡查仍按设置隐藏或删除内容，这些操作都不会自动封禁发布者。

「举报管理 → AI 封禁复核」列出待办，每页 20 条。管理员须拥有举报与用户管理权限。选择不封禁，或核实后选择 IP、浏览器指纹或两者并确认永久封禁。共享网络下应谨慎选择 IP。复核完成时删除该条待办并写入审计日志。复核只决定封禁，不会重新发布或恢复内容。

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

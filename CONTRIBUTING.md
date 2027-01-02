# 参与姜中 Pulse 校园墙

欢迎修正文档、反馈使用障碍、改进界面或提交代码。参与前请阅读[行为准则](CODE_OF_CONDUCT.md)。疑似安全漏洞请按[安全政策](SECURITY.md)私下报告。

## 反馈问题

先搜索[已有问题](https://github.com/arona-awa/jz-pulse2.0/issues)。如果没有相同报告，请[选择模板](https://github.com/arona-awa/jz-pulse2.0/issues/new/choose)，说明使用的是网页、PWA 还是 Android App，附上版本和能重复观察到问题的步骤。

请使用虚构昵称和测试内容。账号申诉、删帖或具体同学之间的纠纷请使用站内举报或申诉渠道，不要把当事人资料放到 GitHub。

## 本地开发

1. Fork 仓库，在自己的副本中从最新的 `main` 创建主题分支。
2. 按 [README 快速开始](README.md#快速开始) 准备 Go 环境，版本以 [go.mod](go.mod) 为准。用空数据目录和本地 SQLite 完成安装，勿连接生产数据库。
3. 在项目根目录运行 `go run .`，首次访问 `http://localhost:16868/install`。网页模板和静态资源随 Go 程序嵌入，修改后需重新启动构建。Android 相关步骤见 [Android 说明](android/README.md)。
4. 修改 Go 文件后用 `gofmt -w` 格式化本次改动的文件，并运行以下检查。

```sh
go test ./...
go vet ./...
git diff --check
```

## 提交变更

- 每个 PR 解决一个明确问题，说明改动动机、验证步骤和未覆盖的场景。修复缺陷时尽量加入回归测试。
- 页面改动请检查桌面与手机宽度、登录和访客状态、键盘操作及浅色和深色主题。截图请使用测试数据。无障碍检查见[无障碍声明](ACCESSIBILITY.md)。
- 涉及存储时说明 SQLite 与 MySQL 的兼容性、迁移和回退方法。涉及音乐转码时说明 FFmpeg、FFprobe 和 Opus 测试条件。
- 不提交本地配置、数据库、上传目录、日志、签名证书、密钥或构建产物。使用第三方素材前请确认来源及许可。
- 面向用户的功能变更请在[更新日志](Update%20Notes.md)中说明。发送到本仓库的 `main` 分支后，根据评审意见在同一分支追加修改。

项目代码采用 [MIT 许可证](LICENSE)。请保留原有版权及许可声明。

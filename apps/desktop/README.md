# ABYSS 桌面面试客户端

## macOS（Apple 芯片）

面向 Apple 芯片、macOS 13 或更高版本。打开 `ABYSS-macOS-arm64.dmg`，把 `ABYSS.app` 拖到「应用程序」，弹出磁盘镜像，再从「应用程序」启动。无需另装 Node、Bun 或数据库。本构建仅做本地签名，没有 Developer ID 签名或 Apple 公证。

首次使用：选择「开始面试」→ Java 后端 / Web 前端 →「自由演练」→ 保留离线模式 →「启动自由演练」→「提取下一题」。提交至少一题后可结算战报。离线模式使用本地确定性流程，不调用付费模型。在线模型、语音需要另外配置并授权；账号和内容分发需要管理服务。会话记录保存在本机，更新应用时请保留用户数据。

## 在 Apple 芯片 Mac 上构建

在仓库根目录使用原生 arm64 Bun 1.4.4、Node.js 24 和 macOS 命令行工具：

```sh
bun install --frozen-lockfile --ignore-scripts
bun run desktop:runtime
bun run delivery:mac
cd .cache/delivery-mac
shasum -a 256 -c ABYSS-macOS-arm64.dmg.sha256
```

打包脚本将当前 Bun 可执行文件、编译后的本地 Agent 和 Electron 客户端组装到应用中，使用独立临时档案检查签名、Agent 连接、双岗及封面加载，再创建并校验 DMG。Windows 继续使用 `bun run delivery:package`。

推送到 `UI` 后，打开 GitHub Actions → ABYSS macOS Apple Silicon → 对应的成功运行 → Artifacts，下载 `ABYSS-macOS-arm64`。解压后包含 DMG 和 SHA-256 校验文件，保留 7 天。该工作流不发布 Release，也不会自动更新已安装的应用。

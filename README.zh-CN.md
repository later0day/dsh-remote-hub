# dsh-remote-hub

## DSH 兼容性

当前隔离适配显式支持 Host `0.4.0-rc.1`；插件声明的 `engines.dsh` 与相关 DSH peer 依赖均包含精确版本 `0.4.0-rc.1`。本说明不代表已部署到生产环境。

Alpha.2 分支在通用文件访问前检查所有已授权的本地根目录；已验证的执行宿主保留各自身份。远端项目占位目录仍拒绝通用本地文件与终端访问，冷会话也保持相同限制。

0.1.5 通过公开的 `domain/changed` 删除提交通知，同步清理侧边栏已删除工作区对应的远程登记。删除保留远程目录和会话记录，只清理登记与私有本地绑定，刷新项目列表不再重新创建项目。持久化工作区身份兼容旧登记迁移和重启恢复；提交前失败的删除仍保留项目。新建时先建立绑定目录再调用 Alpha.2 的 realpath 查询；占位目录已不存在时，清理使用已记录的工作区身份。生命周期回归覆盖页面及 MCP 列表读取、真实文件系统查询、并发读取、通知写盘失败、本地项目隔离，以及 MCP 删除兼容。DSH 源码和独立 Control 部署均不变。

通过出站 WebSocket 管理远程机器的 DSH 外部插件。远程机器只运行 `dsh-remote-daemon`；主机注册、状态管理、命令/文件/终端路由、远程项目接入和浏览器 UI 均由 DSH 插件提供，无需修改 DSH 核心源码。

[English](README.md)

## 功能

- 一次性限时注册，daemon 自动生成 Ed25519 设备身份
- 出站 WSS、心跳与租约过期、重连代次、旧连接隔离和设备撤销
- 远程命令执行，分别返回 stdout/stderr，并支持超时
- 通过二进制多路复用通道分页读取文件、原子写入文件
- 交互式 PTY：打开、写入、读取、调整大小和关闭
- 将远程项目合并到 `dsh-mcp-workspace` 项目 API
- 为远程项目提供原生 DSH 工作区标识，并通过 WSS 路由 Agent 文件与 Shell 工具
- 在 **设置 → 远程连接** 显示需要登录才能访问的主机列表，在原生工作区选择器中统一选择本地与远程项目
- 在同一选择器中 **添加本地项目… / 添加远程项目…**

浏览器列表会显示在线、离线和已撤销状态，以及标签、主机名、系统/架构、远程地址、最后心跳、隔离代次、设备 ID 和能力。页面挂载期间每 15 秒刷新一次；刷新失败时会保留最后一次成功获取的数据。会话输入框上方的原生工作区选择器统一显示 **本地项目 / 远程项目**，按原生 Workspace ID 区分同名项目，支持搜索名称、目录和主机标签；只展示在线远程项目，离线或已撤销的项目不进入列表及搜索结果，没有在线项目时也不显示远程分组，主机重新上线后项目自动恢复显示。设置页保留完整主机列表。菜单底部可 **添加本地项目… / 添加远程项目…**：本地复用 DSH 原生目录选择器，远程选择在线主机及允许的目录。这里的“本地”指当前 DSH 主机。选择项目沿用原生回调，保留草稿迁移与会话导航，远程标准模式及工具隔离仍由既有 Host 守卫保证。加载项目元数据失败时显示重试，避免把远程绑定误标成本地。设置页仍是详细的主机管理界面。

创建远程项目时，插件会先确认所选主机在线，并验证绝对目录存在于配置的 `remoteRoots` 中，再持久化项目。随后，插件把一个持久化的本地占位目录注册为原生 DSH 工作区，并在占位目录内保存远程绑定。打开项目仍使用 DSH 原生工作区和会话导航；Agent 级工具替换会把 `read`、`write`、`edit`、`glob`、`grep` 和 `bash` 路由到绑定的远程目录。普通本地工作区继续使用原生本地工具。

远程工作区当前使用标准 Agent 模式。Host 在创建远程会话时选择标准模式，并持续检查后续模式选择：Alpha.2 原生导航复用空白会话、重新应用默认 PTC 模式时，也会自动恢复标准模式。模式恢复期间以及无法切换模式的旧会话中，Agent 级工具执行守卫拒绝本地主机上的 PTC 执行；旧的已开始 PTC 会话需要另建标准模式会话。MCP 明确请求远程 PTC 模式时会直接拒绝。PTC 运行时支持在远程主机执行之前，远程项目暂不启用 PTC。Agent 的 `read` 和 `edit` 替换工具当前会拒绝大于 32 MiB 的单个文件；底层 `remote_read_file` 操作仍支持按字节分页读取。

远程会话中的主机本地工作区界面会直接拒绝访问：DSH 通用文件和终端 API 会被阻止，遗留的本地终端会被关闭；Better Sidebar 的文件、Git、归档、监听、预览、上传、保存和外部打开路由也会在接触占位目录之前拒绝请求。请改用 Agent 已路由的工具或 Remote Hub 操作。普通本地工作区不受影响。

## 架构

远程机器只运行 daemon，中心控制面全部由此外部 DSH 插件实现：

```text
远程机器                              DSH 主机
┌──────────────────┐  出站 WSS    ┌──────────────────────────────┐
│ dsh-remote-daemon├──────────────►│ dsh-remote-hub 插件           │
│ 身份 + 命令执行   │  心跳         │ 注册表 + MCP + 浏览器 UI      │
│ 文件 + PTY       │  二进制复用    │ dsh-mcp-workspace 扩展        │
└──────────────────┘               └──────────────────────────────┘
```

WSS 路由使用 `auth: anonymous` 只是为了绕过浏览器用户认证；协议随后会执行 Ed25519 挑战/响应设备认证。升级连接前仍会经过 DSH 的 Host/Origin 防护。

## 远程主机上线

正式产品针对每种服务模式只需一条命令。Linux 会安装 systemd 系统服务：

```sh
curl -fsSL https://dsh.example/remote/install.sh | sudo bash -s -- \
  --token "$ONE_TIME_ENROLLMENT_TOKEN" \
  --label "ecs-prod-01"
```

有用户登录的 Mac 去掉 `sudo`，安装用户级 LaunchAgent；无人值守 Mac 保留 `sudo` 并增加 `--system`，安装 LaunchDaemon。安装器会识别 x64/arm64，安装并校验 daemon 包，按需配置信任的私有 CA，执行一次注册，并安装平台原生保活服务。初始化完成后脚本退出：systemd/launchd 负责进程恢复和开机/登录自启，daemon 自己负责心跳和 WSS 断线重连。

配置 `distributionDir` 后，Hub 会在 `<distributionPath>/install.sh` 发布真实安装器，同时提供经过校验的 daemon 包、校验和及 manifest。包的 SHA-256 与 `manifest.json` 不一致时 Hub 会拒绝分发；安装器在安装前还会再次校验。安装参数及 Linux/macOS 服务行为见 `dsh-remote-daemon` README。不得长期使用 `curl -k`，也不得关闭 Node TLS 校验。

通过 MCP 管理工具生成一次性令牌：

```json
create_host_enrollment({ "label": "ecs-prod-01", "ttlSeconds": 600 })
```

推荐项目根目录：Linux 使用 `/srv/dsh-projects`，用户级 Mac 使用 `~/DSHProjects`，无人值守 Mac 使用 `/Users/Shared/DSHProjects`。远程主机实际使用的每个根目录都必须同时出现在本插件的 `remoteRoots` 配置中。

## 配置

```yaml
- id: remote-hub
  config:
    routePath: /remote/v1
    publicWsUrl: wss://relay.example.com/remote/v1
    storePath: /var/lib/dsh/remote-hub/state.json
    remoteProjectStorePath: /var/lib/dsh/remote-hub/remote-projects.json
    distributionDir: /var/lib/dsh/remote-hub/distribution
    distributionPath: /remote
    heartbeatIntervalSeconds: 15
    leaseSeconds: 60
    enrollmentTtlSeconds: 600
    execTimeoutSeconds: 90
    browserPollSeconds: 15
    browserRequestTimeoutSeconds: 10
    remoteRoots:
      - /srv/dsh-projects
```

命令工作目录、文件路径和远程项目必须位于 `remoteRoots` 中；空列表会禁用命令、文件和项目路由。hub 会在分发前执行词法路径检查，daemon 会在远程机器上解析规范路径。daemon 仍以其操作系统用户权限运行，因此这项路由限制不是操作系统沙箱。

`distributionDir` 可选。启用后，目录必须包含 `install.sh`、`manifest.json` 和 manifest 指定的包；manifest 必须包含 `kind: "dsh-remote-daemon/distribution"`。包分发还要求配置使用 `wss://` 的 `publicWsUrl`，Hub 会使用其 HTTPS 源站生成包地址。匿名精确路由为 `<distributionPath>/install.sh`、`<distributionPath>/manifest.json`、`<distributionPath>/package.tgz` 和 `<distributionPath>/package.tgz.sha256`；响应中绝不会包含注册令牌。不配置 `distributionDir` 即关闭公网包分发。

MCP 和远程项目集成要求 `dsh-mcp-workspace >=0.5.0 <0.6.0`。

## MCP 工具

`dsh-mcp-workspace` 管理端点会新增：

- 生命周期：`create_host_enrollment`、`list_host_enrollments`、`cancel_host_enrollment`、`list_hosts`、`get_host`、`revoke_host`
- 命令/文件：`remote_exec`、`remote_read_file`、`remote_write_file`
- 终端：`remote_terminal_open`、`remote_terminal_write`、`remote_terminal_read`、`remote_terminal_resize`、`remote_terminal_close`
- 项目：`create_remote_project`、`list_remote_projects`；具备生命周期处理的删除操作使用现有 `delete_project` 工具

远程项目还会合并到现有 `list_projects`、`project_info`、`read_file` 和 `list_files` 平台操作中。`create_session`、`send_message`、`get_status`、`wait_for_result` 和对话记录读取等会话操作会使用项目的原生工作区标识。在标准模式下，会话的核心文件工具和 Shell 命令会对远程绑定执行；明确请求远程 PTC 模式时会安全拒绝。

## 浏览器 API

- `GET /plugins/dsh-remote-hub/hosts` 向已认证的 owner principal 返回已保留主机；该资源路由也支持 owner 已认证的 `HEAD`。
- `GET /plugins/dsh-remote-hub/projects` 向 owner principal 返回已登记远程项目和配置根目录。
- `POST /plugins/dsh-remote-hub/projects/create` 为 owner principal 验证并创建远程项目；接受 JSON `{ "hostId", "remotePath", "title"? }`，请求体上限为 32 KiB。

响应均使用 `Cache-Control: no-store`；主机响应不会暴露注册令牌或私钥。hub 会持久化每台主机最近的心跳时间和远程地址，使这些信息在主机离线后仍可查看。daemon 的 WSS 路由继续使用独立的设备认证。

## 安全说明

- 注册令牌一次性、短时有效，服务端只存储 SHA-256 摘要
- 设备私钥永不离开 daemon 所在机器
- MCP 管理令牌不会发送给 daemon
- 重连代次会隔离旧连接
- 撤销设备会立即关闭当前连接并阻止重连
- 格式错误的帧、未知流、过时代次和配置根目录外路径均会拒绝处理

## 开发

使用 `package.json` 声明的 Node 版本：

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

对预发布环境运行全部实时测试：

```bash
node scripts/regression.mjs http://127.0.0.1:3081/mcp /path/to/admin.token
```

回归脚本覆盖身份/注册、命令执行、文件、PTY 和远程项目。原生工作区验收脚本还会验证会话路由和本地占位目录隔离：

```bash
node scripts/e2e-native-workspace.mjs http://127.0.0.1:3081/mcp /path/to/admin.token /path/to/daemon-state.json
```

若预发布配置使用其他可写根目录，请设置 `E2E_REMOTE_ROOT`。

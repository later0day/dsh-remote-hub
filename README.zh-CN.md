# dsh-remote-hub

通过出站 WebSocket 管理远程机器的 DSH 外部插件。远程机器只运行 `dsh-remote-daemon`；主机注册、状态管理、命令/文件/终端路由、远程项目接入和浏览器 UI 均由 DSH 插件提供，无需修改 DSH 核心源码。

[English](README.md)

## 功能

- 一次性限时注册，daemon 自动生成 Ed25519 设备身份
- 出站 WSS、心跳与租约过期、重连代次、旧连接隔离和设备撤销
- 远程命令执行，分别返回 stdout/stderr，并支持超时
- 通过二进制多路复用通道分页读取文件、原子写入文件
- 交互式 PTY：打开、写入、读取、调整大小和关闭
- 将远程项目合并到 `dsh-mcp-workspace` 项目 API
- 在 **设置 → 远程连接** 和空白对话首页显示需要登录才能访问的主机列表
- **新建项目** 可选择官方本地工作区选择器，或选择在线远程主机和目录

浏览器列表会显示在线、离线和已撤销状态，以及标签、主机名、系统/架构、远程地址、最后心跳、隔离代次、设备 ID 和能力。页面挂载期间每 15 秒刷新一次；刷新失败时会保留最后一次成功获取的数据。首页卡片汇总已保留的环境，在线主机优先并最多显示三台；设置页仍是详细管理界面。

创建远程项目时，插件会先确认所选主机在线，并验证绝对目录存在于配置的 `remoteRoots` 中，再持久化项目。该结果是供远程文件、命令和终端使用的 MCP 远程项目，不是 DSH 核心工作区，也不能承载 DSH 对话会话。由于 DSH 当前没有外部远程工作区 provider 接口，本地项目继续复用官方工作区选择器。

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

## 配置

```yaml
- id: remote-hub
  config:
    routePath: /remote/v1
    publicWsUrl: wss://relay.example.com/remote/v1
    storePath: /var/lib/dsh/remote-hub/state.json
    remoteProjectStorePath: /var/lib/dsh/remote-hub/remote-projects.json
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

MCP 和远程项目集成要求 `dsh-mcp-workspace >=0.5.0 <0.6.0`。

## MCP 工具

`dsh-mcp-workspace` 管理端点会新增：

- 生命周期：`create_host_enrollment`、`list_host_enrollments`、`cancel_host_enrollment`、`list_hosts`、`get_host`、`revoke_host`
- 命令/文件：`remote_exec`、`remote_read_file`、`remote_write_file`
- 终端：`remote_terminal_open`、`remote_terminal_write`、`remote_terminal_read`、`remote_terminal_resize`、`remote_terminal_close`
- 项目：`create_remote_project`、`list_remote_projects`、`delete_remote_project`

远程项目还会合并到现有 `list_projects`、`project_info`、`read_file` 和 `list_files` 平台操作中。DSH 对话会话仍在本机运行；操作远程项目时请使用远程命令或终端工具。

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

回归脚本覆盖身份/注册、命令执行、文件、PTY 和远程项目。若预发布配置使用其他可写根目录，请设置 `E2E_REMOTE_ROOT`。

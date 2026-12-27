# dsh-remote-hub

The Alpha.2 fork checks every authorized local root before generic Files access. Verified execution-host roots retain their own host identity; remote project placeholders still deny local Files and Terminal access, including cold Sessions.

Version 0.1.5 links native sidebar Workspace removal to the remote registration through the public, post-durability `domain/changed` event. Removing a remote Workspace keeps its remote directory and Session history, removes only its registration and private local binding, and no longer recreates it on the next project-list refresh. Stored Workspace identities support existing-record migration and recovery after restart; failed pre-commit removals keep the project available. New bindings exist before Alpha.2's realpath lookup, and cleanup uses the known Workspace identity when a placeholder is already gone. The lifecycle regression suite covers browser/MCP list reads, real filesystem lookup, concurrent reads, notification persistence failure, local-project isolation, and MCP deletion compatibility. DSH source and the separate Control deployment are unchanged.

External DSH plugin for managing remote machines over outbound WebSocket connections. A remote machine runs `dsh-remote-daemon`; the hub keeps enrollment, host state, command/file/terminal routing, remote-project integration, and browser UI inside the DSH plugin boundary. No DSH core patch is required.

[简体中文](README.zh-CN.md)

## Features

- one-time expiring enrollment backed by a daemon-generated Ed25519 identity
- outbound WSS connection, heartbeat/lease expiry, reconnect generations, fencing, and revocation
- remote command execution with separated stdout/stderr and deadlines
- paged file reads and atomic file writes using binary multiplexed channels
- interactive PTY open, write, read, resize, and close operations
- remote projects merged into the `dsh-mcp-workspace` project APIs
- native DSH Workspace identities for remote projects, with Agent file and shell tools routed over WSS
- authenticated host inventory under **Settings → Remote connection** and unified local and remote projects in the native Workspace selector
- **Add local project… / Add remote project…** actions in that same selector

The browser inventory shows online, offline, and revoked hosts with their label, hostname, OS/architecture, remote address, last heartbeat, fencing generation, device ID, and advertised capabilities. It refreshes every 15 seconds while mounted and preserves the last successful result when a refresh fails. The native Workspace selector above the composer groups **Local projects / Remote projects**, joins by Workspace identity, and searches titles, project paths and host labels. Only online remote projects appear in the selector; offline and revoked projects are hidden, including from search, and an empty remote group is omitted. A project reappears when its host reconnects. Settings retains the complete host inventory. Its footer adds local directories through DSH’s native directory browser or remote projects on an online host under an allowed root. “Local” means the current DSH host. Selection retains the native owner callback and draft transfer; the existing Host guard continues to enforce Standard mode and remote tool isolation. A metadata loading failure offers a retry rather than misclassifying remote bindings as local. Settings remains the detailed host management view.

Remote creation validates that the selected host is online and the absolute directory exists under a configured `remoteRoots` entry before persisting it. The plugin then registers a durable local placeholder as a native DSH Workspace and stores the remote binding inside that placeholder. Opening the project uses normal DSH Workspace and Session navigation, while Agent-scoped replacements route `read`, `write`, `edit`, `glob`, `grep`, and `bash` to the bound remote directory. Ordinary local Workspaces keep their native local tools.

Remote Workspaces currently use Standard agent mode. The Host selects Standard at creation and monitors later selections, including Alpha.2 native navigation reapplying the default PTC preset when it reuses a blank Session. An Agent-scoped execution guard denies host-local PTC while correction is queued or a started Session refuses the mode change; start a new Standard Session for such old PTC history. Explicit MCP requests for remote PTC mode are rejected. PTC remains unavailable until its runtime can execute on the remote host. The Agent `read` and `edit` replacements currently reject individual files larger than 32 MiB; the lower-level `remote_read_file` operation remains byte-paged.

Host-local workspace surfaces fail closed for remote Sessions: DSH's generic Files and Terminal APIs are blocked, retained local terminals are closed, and Better Sidebar's file, Git, archive, watch, preview, upload, save, and external-open routes are denied before they touch the placeholder. Use the Agent's routed tools or Remote Hub operations instead. Ordinary local Workspaces are unaffected.

## Architecture

Only the daemon runs on the remote machine. The central control plane is this external DSH plugin:

```text
remote machine                         DSH host
┌──────────────────┐ outbound WSS  ┌──────────────────────────────┐
│ dsh-remote-daemon├───────────────►│ dsh-remote-hub plugin        │
│ identity + exec  │ heartbeat      │ registry + MCP + browser UI  │
│ files + PTY      │ binary mux     │ dsh-mcp-workspace extension  │
└──────────────────┘                └──────────────────────────────┘
```

The WSS route uses `auth: anonymous` only to bypass browser-user authentication. The protocol then performs its own Ed25519 challenge/response device authentication, and DSH's Host/Origin fence still runs before upgrade.

## Remote-host onboarding

The production onboarding contract is one command per service mode. Linux installs a systemd system service:

```sh
curl -fsSL https://dsh.example/remote/install.sh | sudo bash -s -- \
  --token "$ONE_TIME_ENROLLMENT_TOKEN" \
  --label "ecs-prod-01"
```

An interactive Mac omits `sudo` to install a per-user LaunchAgent. An unattended Mac retains `sudo` and adds `--system` for a LaunchDaemon. The installer detects x64/arm64, installs and verifies the daemon package, configures private-CA trust when needed, enrolls once, and installs the native supervisor. It exits after initialization: systemd/launchd handles process recovery and boot/login startup, while the daemon handles heartbeat and WSS reconnection.

When `distributionDir` is configured, the Hub publishes the real installer at `<distributionPath>/install.sh`, plus its verified daemon package, checksum and manifest. The Hub refuses to serve a package whose SHA-256 does not match `manifest.json`; the installer verifies it again before installation. See the `dsh-remote-daemon` README for installer options and Linux/macOS service behavior. Do not use a permanent `curl -k` or disable Node TLS verification.

Create the single-use token with the MCP admin tool:

```json
create_host_enrollment({ "label": "ecs-prod-01", "ttlSeconds": 600 })
```

Recommended roots are `/srv/dsh-projects` for Linux, `~/DSHProjects` for a user Mac, and `/Users/Shared/DSHProjects` for an unattended Mac. Every root used by a remote host must also appear in this plugin's `remoteRoots` configuration.

## Configuration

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

`remoteRoots` is required for command working directories, file paths, and remote projects. An empty list disables command/file/project routing. The hub checks paths lexically before dispatch, and the daemon canonicalizes them on the remote side. The daemon still runs with its operating-system user's permissions; this routing restriction is not an OS sandbox.

`distributionDir` is optional. When enabled it must contain `install.sh`, `manifest.json`, and the package named by that manifest; the manifest must carry `kind: "dsh-remote-daemon/distribution"`. Distribution also requires a `publicWsUrl` using `wss://`; its HTTPS origin is used for package URLs. The anonymous exact routes are `<distributionPath>/install.sh`, `<distributionPath>/manifest.json`, `<distributionPath>/package.tgz`, and `<distributionPath>/package.tgz.sha256`; enrollment tokens are never placed in these responses. Omit `distributionDir` to disable public package distribution.

The plugin requires `dsh-mcp-workspace >=0.5.0 <0.6.0` for MCP and remote-project integration.

## MCP tools

The `dsh-mcp-workspace` admin endpoint gains:

- lifecycle: `create_host_enrollment`, `list_host_enrollments`, `cancel_host_enrollment`, `list_hosts`, `get_host`, `revoke_host`
- commands/files: `remote_exec`, `remote_read_file`, `remote_write_file`
- terminals: `remote_terminal_open`, `remote_terminal_write`, `remote_terminal_read`, `remote_terminal_resize`, `remote_terminal_close`
- projects: `create_remote_project`, `list_remote_projects`; lifecycle-aware deletion uses the existing `delete_project` tool

Remote projects are also merged into the existing `list_projects`, `project_info`, `read_file`, and `list_files` platform operations. Session operations including `create_session`, `send_message`, `get_status`, `wait_for_result`, and transcript reads use the project's native Workspace identity. In Standard mode, the Session's core file tools and shell commands execute against the remote binding; explicit remote PTC requests fail closed.

## Browser API

- `GET /plugins/dsh-remote-hub/hosts` lists the retained host inventory for the authenticated owner principal. Owner-authenticated `HEAD` is also supported by this resource route.
- `GET /plugins/dsh-remote-hub/projects` returns registered remote projects and configured roots to the owner principal.
- `POST /plugins/dsh-remote-hub/projects/create` validates and creates a remote project for the owner principal. It accepts JSON `{ "hostId", "remotePath", "title"? }` and limits request bodies to 32 KiB.

Responses use `Cache-Control: no-store`; host responses do not expose enrollment secrets or private keys. The hub persists each host's last heartbeat and remote address so they remain visible while it is offline. The daemon WSS route remains independently device-authenticated.

## Security notes

- enrollment tokens are one-time and short-lived; only their SHA-256 digest is stored
- private device keys never leave the daemon machine
- the MCP admin token is never sent to a daemon
- reconnect generations fence stale sockets
- revocation closes the active connection and blocks reconnect
- malformed frames, unknown streams, stale generations, and paths outside configured roots fail closed

## Development

Use the supported Node version declared in `package.json`:

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Run all live suites against a staging profile:

```bash
node scripts/regression.mjs http://127.0.0.1:3081/mcp /path/to/admin.token
```

The regression runner covers identity/enrollment, exec, files, PTY, and remote projects. The native Workspace acceptance runner additionally proves Session routing and local-placeholder isolation:

```bash
node scripts/e2e-native-workspace.mjs http://127.0.0.1:3081/mcp /path/to/admin.token /path/to/daemon-state.json
```

Set `E2E_REMOTE_ROOT` when the staging profile uses a different writable configured root.

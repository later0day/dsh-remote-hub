# dsh-remote-hub

Phase-1 DSH plugin for outbound-only remote hosts. It adds an authenticated WSS
control route and contributes host enrollment/status/revocation tools to the
existing `dsh-mcp-workspace` platform endpoint.

This package is an external DSH plugin and changes no harness source. The only
standalone counterpart is `dsh-remote-daemon` on the remote machine.

## Current Phase-1 scope

- one-time, expiring enrollment tokens (only SHA-256 is stored)
- daemon-generated Ed25519 device identity
- challenge/response authentication on every WSS connection
- stable device id, boot id and persisted connection generation
- one live connection per device; a newer generation fences the old socket
- application heartbeat and lease expiry
- immediate revocation of a live device
- host facts and capabilities visible through MCP

It does **not** execute shell/files yet. Those channels are Phase 2.

## MCP platform tools

After loading this plugin behind `dsh-mcp-workspace`, `/mcp/_admin` gains:

- `create_host_enrollment`
- `list_host_enrollments`
- `cancel_host_enrollment`
- `list_hosts`
- `get_host`
- `revoke_host`

## Configuration

```yaml
- id: remote-hub
  config:
    routePath: /remote/v1
    publicWsUrl: wss://relay.example.com/remote/v1
    heartbeatIntervalSeconds: 15
    leaseSeconds: 60
    enrollmentTtlSeconds: 600
```

The WSS route uses `auth: anonymous` only to bypass browser-user auth; the
protocol performs its own Ed25519 device authentication. DSH's Host/Origin
fence still runs before the route.

## Security

- enrollment tokens are one-time and short-lived
- private device keys never leave the daemon host
- the MCP admin token is never sent to a daemon
- permanent device authentication is key-based, not a bearer enrollment token
- revocation closes the active connection and blocks reconnect
- malformed frames and stale generations fail closed

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

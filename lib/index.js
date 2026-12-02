import z from "@deepseek-ai/schemastery";
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z as z$1 } from "zod";
// src/config.ts
/** Configuration for the remote-host WSS control plane. */
const Config = z.object({
	routePath: z.string().default("/remote/v1"),
	publicWsUrl: z.string(),
	storePath: z.string(),
	enrollmentTtlSeconds: z.natural().min(30).default(600),
	helloTimeoutSeconds: z.natural().min(1).default(10),
	heartbeatIntervalSeconds: z.natural().min(1).default(15),
	leaseSeconds: z.natural().min(3).default(60),
	maxPayloadBytes: z.natural().min(1024).default(1048576)
});
// src/types.ts
const WS_SUBPROTOCOL = "dsh-remote-control.v1";
// src/protocol.ts
/** Version-1 WSS control-plane frames and device-key proof helpers. */
function record(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value : void 0;
}
function strings(value) {
	return Array.isArray(value) && value.every((item) => typeof item === "string") ? [...value] : void 0;
}
/** Parse one strict client frame; unknown fields are harmless, malformed required fields throw. */
function parseClientFrame(text) {
	let value;
	try {
		value = JSON.parse(text);
	} catch {
		throw new Error("frame is not valid JSON");
	}
	const row = record(value);
	if (row === void 0 || typeof row.type !== "string") throw new Error("frame must be an object with type");
	if (row.type === "hello") {
		const capabilities = strings(row.capabilities);
		if (row.protocol !== 1 || typeof row.publicKeyPem !== "string" || typeof row.signature !== "string" || typeof row.bootId !== "string" || typeof row.daemonVersion !== "string" || typeof row.os !== "string" || typeof row.arch !== "string" || typeof row.hostname !== "string" || capabilities === void 0 || row.deviceId !== void 0 && typeof row.deviceId !== "string" || row.enrollmentToken !== void 0 && typeof row.enrollmentToken !== "string") throw new Error("malformed hello frame");
		if (row.deviceId === void 0 === (row.enrollmentToken === void 0)) throw new Error("hello must name exactly one of deviceId or enrollmentToken");
		return {
			type: "hello",
			protocol: 1,
			...row.deviceId === void 0 ? {} : { deviceId: row.deviceId },
			...row.enrollmentToken === void 0 ? {} : { enrollmentToken: row.enrollmentToken },
			publicKeyPem: row.publicKeyPem,
			signature: row.signature,
			bootId: row.bootId,
			daemonVersion: row.daemonVersion,
			os: row.os,
			arch: row.arch,
			hostname: row.hostname,
			capabilities
		};
	}
	if (row.type === "heartbeat") {
		const health = record(row.health);
		if (!Number.isSafeInteger(row.generation) || row.generation < 1 || !Number.isSafeInteger(row.seq) || row.seq < 1 || typeof row.bootId !== "string" || typeof row.sentAt !== "string" || health?.daemon !== "ok") throw new Error("malformed heartbeat frame");
		return {
			type: "heartbeat",
			generation: row.generation,
			seq: row.seq,
			bootId: row.bootId,
			sentAt: row.sentAt,
			health: { daemon: "ok" }
		};
	}
	if (row.type === "pong" && typeof row.nonce === "string") return {
		type: "pong",
		nonce: row.nonce
	};
	throw new Error(`unknown or malformed client frame ${JSON.stringify(row.type)}`);
}
/** DER/SPKI SHA-256 identity of an Ed25519 public key, base64url encoded. */
function publicKeySha256(publicKeyPem) {
	const key = createPublicKey(publicKeyPem);
	if (key.asymmetricKeyType !== "ed25519") throw new Error("device public key must be Ed25519");
	const der = key.export({
		format: "der",
		type: "spki"
	});
	return createHash("sha256").update(der).digest("base64url");
}
/**
* Deterministic challenge proof payload shared with the daemon. The enrollment
* token is deliberately represented only by its presence and never copied into
* logs, signatures or diagnostics.
*/
function signaturePayload(challenge, hello) {
	const fields = {
		protocol: hello.protocol,
		deviceId: hello.deviceId ?? null,
		enrollmentTokenPresent: hello.enrollmentToken !== void 0,
		publicKeySha256: publicKeySha256(hello.publicKeyPem),
		bootId: hello.bootId,
		daemonVersion: hello.daemonVersion,
		os: hello.os,
		arch: hello.arch,
		hostname: hello.hostname,
		capabilities: [...new Set(hello.capabilities)].sort()
	};
	return Buffer.from(`dsh-remote-control.v1\n${challenge}\n${JSON.stringify(fields)}`, "utf8");
}
/** Verify the Ed25519 challenge proof carried by a hello frame. */
function verifyHello(challenge, hello) {
	try {
		return verify(null, signaturePayload(challenge, hello), createPublicKey(hello.publicKeyPem), Buffer.from(hello.signature, "base64"));
	} catch {
		return false;
	}
}
// src/store.ts
/** Durable host identities and one-time enrollment records. */
const EMPTY = {
	version: 1,
	hosts: [],
	enrollments: []
};
function defaultHubStorePath() {
	return join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "remote-hub", "state.json");
}
function tokenHash(token) {
	return createHash("sha256").update(token).digest();
}
function equalHash(hex, token) {
	const expected = Buffer.from(hex, "hex");
	const actual = tokenHash(token);
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function parseStore(raw) {
	const value = JSON.parse(raw);
	if (value === null || typeof value !== "object") throw new Error("remote-hub store must be an object");
	const row = value;
	if (row.version !== 1 || !Array.isArray(row.hosts) || !Array.isArray(row.enrollments)) throw new Error("remote-hub store has an unsupported or malformed schema");
	return {
		version: 1,
		hosts: row.hosts,
		enrollments: row.enrollments
	};
}
var RemoteHubStore = class {
	path;
	now;
	data;
	constructor(path = defaultHubStorePath(), now = Date.now) {
		this.path = path;
		this.now = now;
		try {
			this.data = parseStore(readFileSync(path, "utf8"));
		} catch (error) {
			if (error.code !== "ENOENT") throw new Error(`remote-hub: cannot read store ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
			this.data = EMPTY;
		}
	}
	listHosts() {
		return this.data.hosts;
	}
	getHost(id) {
		return this.data.hosts.find((host) => host.id === id);
	}
	listEnrollments() {
		this.pruneExpired(false);
		return this.data.enrollments.map(({ id, label, createdAt, expiresAt }) => ({
			id,
			label,
			createdAt,
			expiresAt
		}));
	}
	issueEnrollment(label, ttlSeconds) {
		this.pruneExpired(false);
		const token = `dshr_${randomBytes(32).toString("base64url")}`;
		const createdAt = new Date(this.now()).toISOString();
		const record = {
			id: randomUUID(),
			label,
			tokenSha256: tokenHash(token).toString("hex"),
			createdAt,
			expiresAt: new Date(this.now() + ttlSeconds * 1e3).toISOString()
		};
		this.data = {
			...this.data,
			enrollments: [...this.data.enrollments, record]
		};
		this.save();
		return {
			token,
			enrollment: {
				id: record.id,
				label,
				createdAt,
				expiresAt: record.expiresAt
			}
		};
	}
	cancelEnrollment(id) {
		const before = this.data.enrollments.length;
		this.data = {
			...this.data,
			enrollments: this.data.enrollments.filter((row) => row.id !== id)
		};
		if (before === this.data.enrollments.length) return false;
		this.save();
		return true;
	}
	/** Consume an enrollment and create a device identity in one durable write. */
	registerHost(token, publicKeyPem, facts) {
		const now = this.now();
		const enrollment = this.data.enrollments.find((row) => new Date(row.expiresAt).getTime() > now && equalHash(row.tokenSha256, token));
		if (enrollment === void 0) throw new Error("invalid or expired enrollment token");
		const keyHash = publicKeySha256(publicKeyPem);
		if (this.data.hosts.some((host) => host.publicKeySha256 === keyHash && host.revokedAt === void 0)) throw new Error("device key is already enrolled");
		const at = new Date(now).toISOString();
		const host = {
			id: randomUUID(),
			label: enrollment.label,
			publicKeyPem,
			publicKeySha256: keyHash,
			...facts,
			capabilities: [...new Set(facts.capabilities)].sort(),
			createdAt: at,
			updatedAt: at,
			connectionGeneration: 1
		};
		this.data = {
			version: 1,
			hosts: [...this.data.hosts, host],
			enrollments: this.data.enrollments.filter((row) => row.id !== enrollment.id && new Date(row.expiresAt).getTime() > now)
		};
		this.save();
		return host;
	}
	/** Authenticate and advance the fencing generation for an existing host. */
	activateHost(id, publicKeyPem, facts) {
		const current = this.getHost(id);
		if (current === void 0) throw new Error("unknown device");
		if (current.revokedAt !== void 0) throw new Error("device is revoked");
		if (current.publicKeySha256 !== publicKeySha256(publicKeyPem)) throw new Error("device public key does not match enrollment");
		const updated = {
			...current,
			...facts,
			capabilities: [...new Set(facts.capabilities)].sort(),
			connectionGeneration: current.connectionGeneration + 1,
			updatedAt: new Date(this.now()).toISOString()
		};
		this.replaceHost(updated);
		return updated;
	}
	revokeHost(id, reason) {
		const current = this.getHost(id);
		if (current === void 0) throw new Error(`unknown host ${id}`);
		if (current.revokedAt !== void 0) return current;
		const at = new Date(this.now()).toISOString();
		const updated = {
			...current,
			revokedAt: at,
			...reason === void 0 || reason.trim() === "" ? {} : { revokedReason: reason.trim() },
			updatedAt: at
		};
		this.replaceHost(updated);
		return updated;
	}
	replaceHost(host) {
		this.data = {
			...this.data,
			hosts: this.data.hosts.map((row) => row.id === host.id ? host : row)
		};
		this.save();
	}
	pruneExpired(save) {
		const now = this.now();
		const enrollments = this.data.enrollments.filter((row) => new Date(row.expiresAt).getTime() > now);
		if (enrollments.length === this.data.enrollments.length) return;
		this.data = {
			...this.data,
			enrollments
		};
		if (save) this.save();
	}
	save() {
		mkdirSync(dirname(this.path), {
			recursive: true,
			mode: 448
		});
		const temp = `${this.path}.${process.pid}.${randomUUID()}.tmp`;
		writeFileSync(temp, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 384 });
		renameSync(temp, this.path);
	}
};
// src/hub.ts
/** Outbound-WSS device admission, heartbeat leases and online registry. */
const CLOSE_SUPERSEDED = 4001;
const CLOSE_HEARTBEAT_TIMEOUT = 4002;
const CLOSE_REVOKED = 4003;
const CLOSE_AUTH_FAILED = 4004;
function rawText(data) {
	if (typeof data === "string") return data;
	if (Buffer.isBuffer(data)) return data.toString("utf8");
	if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
	return Buffer.concat(data).toString("utf8");
}
function factsOf(hello) {
	return {
		bootId: hello.bootId,
		daemonVersion: hello.daemonVersion,
		os: hello.os,
		arch: hello.arch,
		hostname: hello.hostname,
		capabilities: hello.capabilities
	};
}
function remoteAddress(req) {
	const forwarded = req.headers["x-forwarded-for"];
	return (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0])?.trim() || req.socket.remoteAddress;
}
var RemoteHub = class {
	store;
	config;
	logger;
	wss;
	connections = /* @__PURE__ */ new Map();
	leaseTimer;
	closed = false;
	constructor(store, config, logger) {
		this.store = store;
		this.config = config;
		this.logger = logger;
		this.wss = new WebSocketServer({
			noServer: true,
			maxPayload: config.maxPayloadBytes,
			perMessageDeflate: false,
			handleProtocols: (protocols) => protocols.has("dsh-remote-control.v1") ? WS_SUBPROTOCOL : false
		});
		const sweepMs = Math.max(500, Math.min(config.heartbeatIntervalSeconds * 1e3, 5e3));
		this.leaseTimer = setInterval(() => {
			this.sweepLeases();
		}, sweepMs);
		this.leaseTimer.unref();
	}
	handleUpgrade(req, socket, head) {
		if (this.closed) {
			socket.destroy();
			return;
		}
		if (!String(req.headers["sec-websocket-protocol"] ?? "").split(",").map((value) => value.trim()).includes("dsh-remote-control.v1")) {
			const body = "required WebSocket subprotocol is missing";
			socket.end(`HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nSec-WebSocket-Protocol: ${WS_SUBPROTOCOL}\r\nContent-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`);
			return;
		}
		this.wss.handleUpgrade(req, socket, head, (ws) => {
			this.beginAdmission(ws, req);
		});
	}
	listHosts() {
		return this.store.listHosts().map((host) => this.view(host)).sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
	}
	getHost(id) {
		const host = this.store.getHost(id);
		return host === void 0 ? void 0 : this.view(host);
	}
	revokeHost(id, reason) {
		const host = this.store.revokeHost(id, reason);
		const live = this.connections.get(id);
		if (live !== void 0) {
			this.send(live.ws, {
				type: "error",
				code: "revoked",
				message: "device authorization was revoked"
			});
			live.ws.close(CLOSE_REVOKED, "revoked");
		}
		return this.view(host);
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		clearInterval(this.leaseTimer);
		for (const connection of this.connections.values()) connection.ws.close(1001, "server shutdown");
		this.connections.clear();
		this.wss.close();
	}
	beginAdmission(ws, req) {
		const challenge = {
			type: "challenge",
			protocol: 1,
			challenge: randomBytes(32).toString("base64url"),
			serverTime: (/* @__PURE__ */ new Date()).toISOString()
		};
		const deadline = setTimeout(() => {
			this.send(ws, {
				type: "error",
				code: "hello-timeout",
				message: "device hello did not arrive in time"
			});
			ws.close(CLOSE_AUTH_FAILED, "hello timeout");
		}, this.config.helloTimeoutSeconds * 1e3);
		deadline.unref();
		const fail = (code, reason, detail) => {
			clearTimeout(deadline);
			this.send(ws, {
				type: "error",
				code: reason,
				message: detail
			});
			ws.close(code, reason);
		};
		const onError = (error) => {
			this.logger.warn(`remote-hub WebSocket error before admission: ${error.message}`);
		};
		ws.on("error", onError);
		ws.once("message", (data) => {
			clearTimeout(deadline);
			let hello;
			try {
				const frame = parseClientFrame(rawText(data));
				if (frame.type !== "hello") throw new Error("first frame must be hello");
				hello = frame;
			} catch (error) {
				fail(CLOSE_AUTH_FAILED, "malformed-hello", error instanceof Error ? error.message : String(error));
				return;
			}
			if (!verifyHello(challenge.challenge, hello)) {
				fail(CLOSE_AUTH_FAILED, "invalid-signature", "device challenge signature is invalid");
				return;
			}
			try {
				const host = hello.enrollmentToken === void 0 ? this.store.activateHost(hello.deviceId, hello.publicKeyPem, factsOf(hello)) : this.store.registerHost(hello.enrollmentToken, hello.publicKeyPem, factsOf(hello));
				this.admit(ws, host, remoteAddress(req), onError);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				const revoked = /revoked/u.test(message);
				fail(revoked ? CLOSE_REVOKED : CLOSE_AUTH_FAILED, revoked ? "revoked" : "authentication-failed", message);
			}
		});
		this.send(ws, challenge);
	}
	admit(ws, host, address, admissionError) {
		const prior = this.connections.get(host.id);
		if (prior !== void 0 && prior.ws !== ws) {
			this.send(prior.ws, {
				type: "error",
				code: "superseded",
				message: "a newer connection owns this device"
			});
			prior.ws.close(CLOSE_SUPERSEDED, "superseded");
		}
		const now = Date.now();
		const connection = {
			ws,
			host,
			connectedAt: now,
			...address === void 0 ? {} : { remoteAddress: address },
			lastHeartbeatAt: now,
			lastHeartbeatSeq: 0,
			lastPongAt: now
		};
		this.connections.set(host.id, connection);
		ws.off("error", admissionError);
		ws.on("error", (error) => {
			this.logger.warn(`remote-hub ${host.id} WebSocket error: ${error.message}`);
		});
		ws.on("pong", () => {
			connection.lastPongAt = Date.now();
		});
		ws.on("message", (data) => {
			this.handleFrame(connection, rawText(data));
		});
		ws.once("close", () => {
			if (this.connections.get(host.id) === connection) this.connections.delete(host.id);
		});
		this.send(ws, {
			type: "welcome",
			protocol: 1,
			deviceId: host.id,
			generation: host.connectionGeneration,
			heartbeatIntervalMs: this.config.heartbeatIntervalSeconds * 1e3,
			leaseMs: this.config.leaseSeconds * 1e3,
			serverTime: (/* @__PURE__ */ new Date()).toISOString()
		});
		this.logger.info(`remote-hub host ${host.id} (${host.label}) online generation=${String(host.connectionGeneration)}`);
	}
	handleFrame(connection, text) {
		let frame;
		try {
			frame = parseClientFrame(text);
		} catch (error) {
			this.send(connection.ws, {
				type: "error",
				code: "malformed-frame",
				message: error instanceof Error ? error.message : String(error)
			});
			connection.ws.close(CLOSE_AUTH_FAILED, "malformed frame");
			return;
		}
		if (frame.type === "heartbeat") {
			if (frame.generation !== connection.host.connectionGeneration || frame.bootId !== connection.host.bootId) {
				connection.ws.close(CLOSE_SUPERSEDED, "stale generation");
				return;
			}
			if (frame.seq <= connection.lastHeartbeatSeq) {
				this.send(connection.ws, {
					type: "heartbeat-ack",
					generation: frame.generation,
					seq: connection.lastHeartbeatSeq,
					serverTime: (/* @__PURE__ */ new Date()).toISOString()
				});
				return;
			}
			connection.lastHeartbeatSeq = frame.seq;
			connection.lastHeartbeatAt = Date.now();
			this.send(connection.ws, {
				type: "heartbeat-ack",
				generation: frame.generation,
				seq: frame.seq,
				serverTime: (/* @__PURE__ */ new Date()).toISOString()
			});
			return;
		}
		if (frame.type === "pong") {
			connection.lastPongAt = Date.now();
			return;
		}
		connection.ws.close(CLOSE_AUTH_FAILED, "hello after admission");
	}
	sweepLeases() {
		const now = Date.now();
		for (const connection of this.connections.values()) {
			if (now - connection.lastHeartbeatAt > this.config.leaseSeconds * 1e3) {
				if (this.connections.get(connection.host.id) === connection) this.connections.delete(connection.host.id);
				this.send(connection.ws, {
					type: "error",
					code: "heartbeat-timeout",
					message: "heartbeat lease expired"
				});
				connection.ws.close(CLOSE_HEARTBEAT_TIMEOUT, "heartbeat timeout");
				setTimeout(() => {
					if (connection.ws.readyState !== WebSocket.CLOSED) connection.ws.terminate();
				}, 1e3).unref();
				continue;
			}
			if (connection.ws.readyState === WebSocket.OPEN) connection.ws.ping();
		}
	}
	view(host) {
		const connection = this.connections.get(host.id);
		const state = host.revokedAt !== void 0 ? "revoked" : connection === void 0 ? "offline" : "online";
		return {
			id: host.id,
			label: host.label,
			state,
			generation: host.connectionGeneration,
			createdAt: host.createdAt,
			updatedAt: host.updatedAt,
			...connection === void 0 ? {} : {
				connectedAt: new Date(connection.connectedAt).toISOString(),
				lastHeartbeatAt: new Date(connection.lastHeartbeatAt).toISOString(),
				...connection.remoteAddress === void 0 ? {} : { remoteAddress: connection.remoteAddress }
			},
			bootId: host.bootId,
			daemonVersion: host.daemonVersion,
			os: host.os,
			arch: host.arch,
			hostname: host.hostname,
			capabilities: host.capabilities,
			...host.revokedAt === void 0 ? {} : { revokedAt: host.revokedAt },
			...host.revokedReason === void 0 ? {} : { revokedReason: host.revokedReason }
		};
	}
	send(ws, frame) {
		if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
	}
};
// src/tools.ts
/** MCP platform tools contributed by the remote-hub plugin. */
function registerHubTools(registry, hub, config) {
	const disposers = [
		registry.registerPlatformTool({
			name: "create_host_enrollment",
			description: "Create a one-time, short-lived enrollment token for a remote daemon. The token is shown once; run the returned command on the remote host. This does not expose the MCP admin token.",
			inputSchema: z$1.object({
				label: z$1.string().min(1).max(80),
				ttlSeconds: z$1.number().int().min(30).max(86400).optional()
			}),
			handler: async (args) => {
				const label = String(args.label);
				const ttl = args.ttlSeconds === void 0 ? config.enrollmentTtlSeconds : Number(args.ttlSeconds);
				const issued = hub.store.issueEnrollment(label, ttl);
				const server = config.publicWsUrl ?? config.routePath;
				return {
					enrollmentId: issued.enrollment.id,
					label,
					token: issued.token,
					expiresAt: issued.enrollment.expiresAt,
					server,
					command: `dsh-remote-daemon enroll --server ${JSON.stringify(server)} --token ${JSON.stringify(issued.token)}`,
					note: "The enrollment token is one-time and is not stored in clear text. Do not paste it into task instructions or logs."
				};
			}
		}),
		registry.registerPlatformTool({
			name: "list_host_enrollments",
			description: "List pending, unexpired remote-host enrollments. Clear tokens are never returned.",
			inputSchema: z$1.object({}),
			handler: async () => ({ enrollments: hub.store.listEnrollments() })
		}),
		registry.registerPlatformTool({
			name: "cancel_host_enrollment",
			description: "Cancel a pending remote-host enrollment token.",
			inputSchema: z$1.object({ enrollmentId: z$1.string() }),
			handler: async (args) => {
				const enrollmentId = String(args.enrollmentId);
				if (!hub.store.cancelEnrollment(enrollmentId)) throw new Error(`unknown enrollment ${enrollmentId}`);
				return {
					enrollmentId,
					cancelled: true
				};
			}
		}),
		registry.registerPlatformTool({
			name: "list_hosts",
			description: "List enrolled remote hosts and their live WSS state, connection generation, runtime facts and capabilities.",
			inputSchema: z$1.object({}),
			handler: async () => ({ hosts: hub.listHosts() })
		}),
		registry.registerPlatformTool({
			name: "get_host",
			description: "Read one enrolled remote host and its current WSS heartbeat state.",
			inputSchema: z$1.object({ hostId: z$1.string() }),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const host = hub.getHost(hostId);
				if (host === void 0) throw new Error(`unknown host ${hostId}`);
				return { host };
			}
		}),
		registry.registerPlatformTool({
			name: "revoke_host",
			description: "Revoke a remote host. Its live WSS connection is closed immediately and future authentication is refused.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				reason: z$1.string().max(300).optional()
			}),
			handler: async (args) => ({ host: hub.revokeHost(String(args.hostId), args.reason === void 0 ? void 0 : String(args.reason)) })
		})
	];
	return () => {
		for (const dispose of disposers.reverse()) dispose();
	};
}
// src/index.ts
const name = "dsh-remote-hub";
const inject = ["webServer", "mcpWorkspaceExtensions"];
function resolveConfig(config) {
	const resolved = config;
	if (!resolved.routePath.startsWith("/") || resolved.routePath.endsWith("/")) throw new Error("remote-hub routePath must be an absolute path without a trailing slash");
	if (resolved.publicWsUrl !== void 0 && !/^wss?:\/\//u.test(resolved.publicWsUrl)) throw new Error("remote-hub publicWsUrl must use ws:// or wss://");
	if (resolved.leaseSeconds <= resolved.heartbeatIntervalSeconds) throw new Error("remote-hub leaseSeconds must exceed heartbeatIntervalSeconds");
	return resolved;
}
function apply(ctx, config) {
	const resolved = resolveConfig(config);
	const rawLogger = ctx.logger("remote-hub");
	const hub = new RemoteHub(new RemoteHubStore(resolved.storePath ?? defaultHubStorePath()), resolved, {
		info: (message) => {
			rawLogger.info(message);
		},
		warn: (message) => {
			rawLogger.warn(message);
		}
	});
	ctx.effect(() => ctx.provide("remoteHub", hub), "remote-hub: service");
	ctx.effect(() => () => {
		hub.close();
	}, "remote-hub: lifecycle");
	ctx.effect(() => ctx.webServer.registerUpgrade({
		path: resolved.routePath,
		auth: "anonymous",
		handler: (req, socket, head) => {
			hub.handleUpgrade(req, socket, head);
		}
	}), `remote-hub: ${resolved.routePath}`);
	ctx.effect(() => registerHubTools(ctx.mcpWorkspaceExtensions, hub, resolved), "remote-hub: MCP platform tools");
	rawLogger.info(`remote-hub listening at ${resolved.routePath}`);
}
export { Config, RemoteHub, apply, inject, name };

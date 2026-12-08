import { dirname, join, posix } from "node:path";
import z from "@deepseek-ai/schemastery";
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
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
	maxPayloadBytes: z.natural().min(1024).default(1048576),
	remoteRoots: z.array(z.string()).default([]),
	execTimeoutSeconds: z.natural().min(5).default(90),
	remoteProjectStorePath: z.string(),
	browserPollSeconds: z.natural().min(5).default(15).volatile(),
	browserRequestTimeoutSeconds: z.natural().min(1).default(10).volatile()
});
/** Normalized lexical POSIX containment used before the daemon performs canonical checks. */
function underRoot(roots, path) {
	if (roots.length === 0 || !path.startsWith("/")) return false;
	const target = posix.normalize(path);
	return roots.some((root) => {
		if (!root.startsWith("/")) return false;
		const base = posix.normalize(root);
		return base === "/" || target === base || target.startsWith(`${base}/`);
	});
}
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
/** Parse Phase-1 frames; returns undefined for valid objects with unknown types (Phase-2). */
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
}
function publicKeySha256(publicKeyPem) {
	const key = createPublicKey(publicKeyPem);
	if (key.asymmetricKeyType !== "ed25519") throw new Error("device public key must be Ed25519");
	const der = key.export({
		format: "der",
		type: "spki"
	});
	return createHash("sha256").update(der).digest("base64url");
}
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
function verifyHello(challenge, hello) {
	try {
		return verify(null, signaturePayload(challenge, hello), createPublicKey(hello.publicKeyPem), Buffer.from(hello.signature, "base64"));
	} catch {
		return false;
	}
}
// src/operations.ts
const CHANNEL_STDOUT = 1;
const CHANNEL_STDERR = 2;
const CHANNEL_FILE_DATA = 3;
const CHANNEL_PTY_OUTPUT = 4;
const CHANNEL_PTY_INPUT = 5;
var OperationRouter = class {
	nextId = 0;
	ops = /* @__PURE__ */ new Map();
	byStream = /* @__PURE__ */ new Map();
	pendingSends = /* @__PURE__ */ new Map();
	newStreamId() {
		return ++this.nextId;
	}
	/** Create an exec operation and send the request frame. */
	sendExec(ws, command, options = {}, timeout = 60) {
		const opId = randomUUID();
		const streamId = this.newStreamId();
		const timer = setTimeout(() => this.settle(opId, "exec timed out", null), timeout * 1e3);
		timer.unref();
		return new Promise((resolve, reject) => {
			this.ops.set(opId, {
				operationId: opId,
				streamId,
				resolve,
				reject,
				started: false,
				truncated: false,
				sender: () => {},
				received: 0,
				committed: false,
				timer
			});
			this.byStream.set(streamId, this.ops.get(opId));
			ws.send(JSON.stringify({
				type: "exec-request",
				streamId,
				operationId: opId,
				command,
				...options.cwd === void 0 ? {} : { cwd: options.cwd },
				...options.env === void 0 ? {} : { env: options.env },
				...options.deadlineMs === void 0 ? {} : { deadlineMs: options.deadlineMs },
				...options.roots === void 0 ? {} : { roots: options.roots },
				...options.scope === void 0 ? {} : { scope: options.scope }
			}));
		});
	}
	/** Create a file-read operation and collect the binary file data. */
	sendFileRead(ws, path, options = {}, timeout = 60) {
		const opId = randomUUID();
		const streamId = this.newStreamId();
		const timer = setTimeout(() => this.settle(opId, "file read timed out", null), timeout * 1e3);
		timer.unref();
		return new Promise((resolve, reject) => {
			this.ops.set(opId, {
				operationId: opId,
				streamId,
				resolve,
				reject,
				started: false,
				truncated: false,
				sender: () => {},
				received: 0,
				committed: false,
				timer,
				path,
				data: {
					buf: [],
					bytes: 0,
					maxBytes: options.maxBytes ?? 16777216
				}
			});
			this.byStream.set(streamId, this.ops.get(opId));
			ws.send(JSON.stringify({
				type: "file-read-request",
				streamId,
				operationId: opId,
				path,
				offset: options.offset ?? 0,
				maxBytes: options.maxBytes ?? 1048576,
				...options.roots === void 0 ? {} : { roots: options.roots },
				...options.scope === void 0 ? {} : { scope: options.scope }
			}));
		});
	}
	/** Create a file-write operation: stream bytes as binary file-data frames. */
	sendFileWrite(ws, path, content, options = {}, timeout = 60) {
		const opId = randomUUID();
		const streamId = this.newStreamId();
		const timer = setTimeout(() => this.settle(opId, "file write timed out", null), timeout * 1e3);
		timer.unref();
		return new Promise((resolve, reject) => {
			const op = {
				operationId: opId,
				streamId,
				resolve,
				reject,
				started: false,
				truncated: false,
				sender: () => {},
				received: 0,
				committed: false,
				timer,
				path
			};
			this.ops.set(opId, op);
			this.byStream.set(streamId, op);
			ws.send(JSON.stringify({
				type: "file-write-request",
				streamId,
				operationId: opId,
				path,
				size: content.byteLength,
				...options.mode === void 0 ? {} : { mode: options.mode },
				...options.roots === void 0 ? {} : { roots: options.roots },
				...options.scope === void 0 ? {} : { scope: options.scope }
			}));
			const sendData = () => {
				for (let offset = 0; offset < content.byteLength; offset += 65535) {
					const piece = content.subarray(offset, offset + 65535);
					const header = Buffer.allocUnsafe(7);
					header[0] = 3;
					header.writeUInt32BE(streamId, 1);
					header.writeUInt16BE(piece.byteLength, 5);
					ws.send(Buffer.concat([header, piece]));
				}
				if (content.byteLength === 0) {
					const header = Buffer.allocUnsafe(7);
					header[0] = 3;
					header.writeUInt32BE(streamId, 1);
					header.writeUInt16BE(0, 5);
					ws.send(header);
				}
			};
			if (op.started) sendData();
			else this.pendingSends.set(opId, sendData);
		});
	}
	/** Handle a text frame from the daemon. */
	acceptText(data) {
		let frame;
		try {
			frame = JSON.parse(data.toString());
		} catch {
			return;
		}
		const opId = String(frame.operationId ?? "");
		const streamId = Number(frame.streamId ?? 0);
		if (frame.type === "pty-opened" || frame.type === "pty-error" || frame.type === "pty-exit") {
			const ptyFrame = frame;
			if (frame.type === "pty-opened" || frame.type === "pty-error") {
				const session = this.ptySessions.get(streamId);
				if (session === void 0) return;
				if (frame.type === "pty-opened") session.settleOpen({ streamId });
				else session.settleOpen(new Error(String(ptyFrame.error ?? "pty open failed")));
				return;
			}
			this.finishPty(streamId);
			return;
		}
		const op = streamId === 0 ? this.ops.get(opId) : this.byStream.get(streamId);
		if (op === void 0) return;
		if (frame.type === "exec-accepted") {
			op.started = true;
			op.stdout = {
				buf: [],
				bytes: 0,
				maxBytes: 16777216
			};
			op.stderr = {
				buf: [],
				bytes: 0,
				maxBytes: 16777216
			};
			return;
		}
		if (frame.type === "exec-exit") {
			this.settle(op.operationId, null, frame);
			return;
		}
		if (frame.type === "file-read-result") {
			this.settle(op.operationId, null, frame);
			return;
		}
		if (frame.type === "file-write-accepted") {
			op.started = true;
			const send = this.pendingSends.get(op.operationId);
			if (send !== void 0) {
				this.pendingSends.delete(op.operationId);
				send();
			}
			return;
		}
		if (frame.type === "file-write-result") {
			this.settle(op.operationId, null, frame);
			return;
		}
	}
	/** Handle binary stdout/stderr/file-data frames from the daemon. */
	acceptBinary(src) {
		let offset = 0;
		while (offset + 7 <= src.byteLength) {
			const length = src.readUInt16BE(offset + 5);
			if (src.byteLength < offset + 7 + length) break;
			const channel = src[offset] ?? 1;
			const streamId = src.readUInt32BE(offset + 1);
			const payload = src.subarray(offset + 7, offset + 7 + length);
			offset += 7 + length;
			if (channel === CHANNEL_PTY_OUTPUT) {
				this.appendPtyOutput(streamId, payload);
				continue;
			}
			const op = this.byStream.get(streamId);
			if (op === void 0) continue;
			const target = channel === CHANNEL_STDOUT ? op.stdout : channel === CHANNEL_STDERR ? op.stderr : void 0;
			if (target !== void 0) {
				const remaining = target.maxBytes - target.bytes;
				if (remaining > 0) {
					const data = payload.byteLength > remaining ? payload.subarray(0, remaining) : payload;
					target.buf.push(data);
					target.bytes += data.byteLength;
				}
				if (target.bytes >= target.maxBytes) op.truncated = true;
			} else if (channel === CHANNEL_FILE_DATA) {
				op.received += payload.byteLength;
				if (op.data !== void 0 && op.received <= op.data.maxBytes) op.data.buf.push(payload);
			}
		}
	}
	ptySessions = /* @__PURE__ */ new Map();
	/** Open a PTY on the daemon; resolves once the daemon confirms. */
	openPty(ws, options = {}, timeout = 15) {
		const streamId = this.newStreamId();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.ptySessions.delete(streamId);
				reject(/* @__PURE__ */ new Error("pty open timed out"));
			}, timeout * 1e3);
			timer.unref();
			const session = {
				streamId,
				ws,
				buffer: [],
				cursor: 0,
				exited: false,
				listeners: [],
				timer,
				settleOpen: (value) => {
					clearTimeout(timer);
					if (this.ptySessions.get(streamId) !== session) return;
					if (value instanceof Error) {
						this.ptySessions.delete(streamId);
						reject(value);
						return;
					}
					resolve({ streamId });
				}
			};
			this.ptySessions.set(streamId, session);
			ws.send(JSON.stringify({
				type: "pty-open",
				streamId,
				...options
			}));
		});
	}
	/** Write input to a PTY session as a binary pty-input frame. */
	writePty(streamId, data) {
		const session = this.ptySessions.get(streamId);
		if (session === void 0 || session.exited) return false;
		const payload = Buffer.from(data, "utf8");
		for (let offset = 0; offset < payload.byteLength; offset += 65535) {
			const piece = payload.subarray(offset, offset + 65535);
			const header = Buffer.allocUnsafe(7);
			header[0] = CHANNEL_PTY_INPUT;
			header.writeUInt32BE(streamId, 1);
			header.writeUInt16BE(piece.byteLength, 5);
			session.ws.send(Buffer.concat([header, piece]));
		}
		if (payload.byteLength === 0) {
			const header = Buffer.allocUnsafe(7);
			header[0] = CHANNEL_PTY_INPUT;
			header.writeUInt32BE(streamId, 1);
			header.writeUInt16BE(0, 5);
			session.ws.send(header);
		}
		return true;
	}
	/** Collect output since the last drain; returns the new text. */
	drainPty(streamId) {
		const session = this.ptySessions.get(streamId);
		if (session === void 0) throw new Error(`no pty session ${streamId}`);
		const fresh = session.buffer.slice(session.cursor);
		session.cursor = session.buffer.length;
		return Buffer.concat(fresh).toString("utf8");
	}
	/** Resize a PTY session. */
	resizePty(streamId, cols, rows) {
		const session = this.ptySessions.get(streamId);
		if (session === void 0) throw new Error(`no pty session ${streamId}`);
		session.ws.send(JSON.stringify({
			type: "pty-resize",
			streamId,
			cols,
			rows
		}));
	}
	/** Close a PTY session. */
	closePty(streamId) {
		const session = this.ptySessions.get(streamId);
		if (session === void 0) throw new Error(`no pty session ${streamId}`);
		session.ws.send(JSON.stringify({
			type: "pty-close",
			streamId
		}));
	}
	/** List live PTY session ids. */
	ptyList() {
		return [...this.ptySessions.keys()];
	}
	/** Drop a PTY session's state (after pty-exit). */
	finishPty(streamId) {
		const session = this.ptySessions.get(streamId);
		if (session === void 0) return;
		session.exited = true;
		clearTimeout(session.timer);
		this.ptySessions.delete(streamId);
	}
	appendPtyOutput(streamId, payload) {
		const session = this.ptySessions.get(streamId);
		if (session === void 0) return;
		session.buffer.push(payload);
		if (session.buffer.length > 400) session.buffer.splice(0, session.buffer.length - 400);
	}
	settle(opId, error, terminal) {
		const op = this.ops.get(opId);
		if (op === void 0) return;
		this.ops.delete(opId);
		this.byStream.delete(op.streamId);
		this.pendingSends.delete(opId);
		clearTimeout(op.timer);
		if (error !== null) {
			op.reject(new Error(error));
			return;
		}
		if (terminal === null) return;
		if (typeof terminal.error === "string" && terminal.error.length > 0) {
			op.reject(new Error(terminal.error));
			return;
		}
		if (terminal.type === "exec-exit") {
			const stdout = op.stdout?.buf !== void 0 && op.stdout.buf.length > 0 ? Buffer.concat(op.stdout.buf).toString("utf8") : "";
			const stderr = op.stderr?.buf !== void 0 && op.stderr.buf.length > 0 ? Buffer.concat(op.stderr.buf).toString("utf8") : "";
			op.resolve({
				operationId: opId,
				stdout,
				stderr,
				truncated: op.truncated || Boolean(terminal.truncated),
				exitCode: terminal.exitCode,
				signal: terminal.signal
			});
		} else if (terminal.type === "file-read-result") {
			const content = op.data !== void 0 && op.data.buf.length > 0 ? Buffer.concat(op.data.buf) : Buffer.alloc(0);
			op.resolve({
				operationId: opId,
				bytes: op.received,
				truncated: Boolean(terminal.truncated),
				content: content.toString("base64")
			});
		} else if (terminal.type === "file-write-result") op.resolve({
			operationId: opId,
			committed: Boolean(terminal.committed),
			sha256: terminal.sha256
		});
	}
};
// src/store.ts
/** Durable host identities and one-time enrollment records. */
const EMPTY = {
	version: 1,
	hosts: [],
	enrollments: []
};
function seenFields(seen) {
	if (seen === void 0) return {};
	return {
		lastHeartbeatAt: seen.lastHeartbeatAt,
		...seen.remoteAddress === void 0 ? {} : { remoteAddress: seen.remoteAddress }
	};
}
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
	registerHost(token, publicKeyPem, facts, seen) {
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
			...seenFields(seen),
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
	activateHost(id, publicKeyPem, facts, seen) {
		const current = this.getHost(id);
		if (current === void 0) throw new Error("unknown device");
		if (current.revokedAt !== void 0) throw new Error("device is revoked");
		if (current.publicKeySha256 !== publicKeySha256(publicKeyPem)) throw new Error("device public key does not match enrollment");
		const updated = {
			...current,
			...facts,
			...seenFields(seen),
			capabilities: [...new Set(facts.capabilities)].sort(),
			connectionGeneration: current.connectionGeneration + 1,
			updatedAt: new Date(this.now()).toISOString()
		};
		this.replaceHost(updated);
		return updated;
	}
	/** Persist the most recent connection facts for offline inventory. */
	recordHostSeen(id, lastHeartbeatAt, remoteAddress) {
		const current = this.getHost(id);
		if (current === void 0) throw new Error(`unknown host ${id}`);
		const updated = {
			...current,
			lastHeartbeatAt,
			...remoteAddress === void 0 ? {} : { remoteAddress },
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
	/** Execute a command on a connected host and return stdout/stderr. */
	exec(hostId, command, options = {}) {
		const live = this.connections.get(hostId);
		if (live === void 0) throw new Error(`host ${hostId} is not connected`);
		return live.router.sendExec(live.ws, command, {
			...options,
			roots: this.config.remoteRoots
		}, options.timeout ?? this.config.execTimeoutSeconds);
	}
	/** Read a remote file under the configured roots; returns base64 content. */
	readFile(hostId, path, options = {}) {
		const live = this.connections.get(hostId);
		if (live === void 0) throw new Error(`host ${hostId} is not connected`);
		return live.router.sendFileRead(live.ws, path, {
			...options,
			roots: this.config.remoteRoots
		}, options.timeout ?? this.config.execTimeoutSeconds);
	}
	/** Open an interactive PTY on a connected host. */
	openPty(hostId, options = {}) {
		const live = this.connections.get(hostId);
		if (live === void 0) throw new Error(`host ${hostId} is not connected`);
		return live.router.openPty(live.ws, {
			...options,
			roots: this.config.remoteRoots
		});
	}
	/** Route PTY calls to a connected host's router. */
	pty(hostId) {
		const live = this.connections.get(hostId);
		if (live === void 0) throw new Error(`host ${hostId} is not connected`);
		return {
			write: (streamId, data) => live.router.writePty(streamId, data),
			drain: (streamId) => live.router.drainPty(streamId),
			resize: (streamId, cols, rows) => live.router.resizePty(streamId, cols, rows),
			close: (streamId) => live.router.closePty(streamId),
			list: () => live.router.ptyList()
		};
	}
	/** Write a remote file under the configured roots via atomic temp+rename. */
	writeFile(hostId, path, content, options = {}) {
		const live = this.connections.get(hostId);
		if (live === void 0) throw new Error(`host ${hostId} is not connected`);
		return live.router.sendFileWrite(live.ws, path, content, {
			...options,
			roots: this.config.remoteRoots
		}, options.timeout ?? this.config.execTimeoutSeconds);
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		clearInterval(this.leaseTimer);
		for (const connection of [...this.connections.values()]) {
			this.releaseConnection(connection);
			connection.ws.close(1001, "server shutdown");
		}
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
				if (frame === void 0 || frame.type !== "hello") throw new Error("first frame must be hello");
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
				const address = remoteAddress(req);
				const seen = {
					lastHeartbeatAt: (/* @__PURE__ */ new Date()).toISOString(),
					...address === void 0 ? {} : { remoteAddress: address }
				};
				const host = hello.enrollmentToken === void 0 ? this.store.activateHost(hello.deviceId, hello.publicKeyPem, factsOf(hello), seen) : this.store.registerHost(hello.enrollmentToken, hello.publicKeyPem, factsOf(hello), seen);
				this.admit(ws, host, address, onError);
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
			router: new OperationRouter(),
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
		ws.on("message", (data, isBinary) => {
			if (isBinary) {
				const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
				connection.router.acceptBinary(buf);
				return;
			}
			this.handleFrame(connection, rawText(data));
		});
		ws.once("close", () => {
			this.releaseConnection(connection);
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
			if (error instanceof Error && /JSON|not an object/u.test(error.message)) {
				this.send(connection.ws, {
					type: "error",
					code: "malformed-frame",
					message: error.message
				});
				connection.ws.close(CLOSE_AUTH_FAILED, "malformed frame");
				return;
			}
			try {
				connection.router.acceptText(Buffer.from(text, "utf8"));
			} catch {}
			return;
		}
		if (frame === void 0) {
			try {
				connection.router.acceptText(Buffer.from(text, "utf8"));
			} catch {}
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
		connection.ws.close(CLOSE_AUTH_FAILED, "unknown frame after admission");
	}
	sweepLeases() {
		const now = Date.now();
		for (const connection of this.connections.values()) {
			if (now - connection.lastHeartbeatAt > this.config.leaseSeconds * 1e3) {
				this.releaseConnection(connection);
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
	releaseConnection(connection) {
		if (this.connections.get(connection.host.id) !== connection) return;
		try {
			this.store.recordHostSeen(connection.host.id, new Date(connection.lastHeartbeatAt).toISOString(), connection.remoteAddress);
		} catch (error) {
			this.logger.warn(`remote-hub could not persist last-seen state for ${connection.host.id}: ${error instanceof Error ? error.message : String(error)}`);
		}
		this.connections.delete(connection.host.id);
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
			...connection === void 0 ? {
				...host.lastHeartbeatAt === void 0 ? {} : { lastHeartbeatAt: host.lastHeartbeatAt },
				...host.remoteAddress === void 0 ? {} : { remoteAddress: host.remoteAddress }
			} : {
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
// src/hostsApi.ts
/** Same-origin endpoint that lists enrolled remote hosts. */
const REMOTE_HOSTS_API_PATH = "/plugins/dsh-remote-hub/hosts";
// src/projectsApi.ts
/** Authenticated browser API for remote-project creation. */
/** Same-origin endpoint that lists remote projects and allowed remote roots. */
const REMOTE_PROJECTS_API_PATH = "/plugins/dsh-remote-hub/projects";
/** Same-origin endpoint that creates one remote project. */
const REMOTE_PROJECTS_CREATE_API_PATH = "/plugins/dsh-remote-hub/projects/create";
// src/http.ts
function browserHost(host) {
	return {
		id: host.id,
		label: host.label,
		state: host.state,
		generation: host.generation,
		lastHeartbeatAt: host.lastHeartbeatAt,
		remoteAddress: host.remoteAddress,
		os: host.os,
		arch: host.arch,
		hostname: host.hostname,
		capabilities: host.capabilities
	};
}
/**
* Register the authenticated remote-host list endpoint.
* @param webServer - DSH Host Web server.
* @param hub - Live remote-host registry.
* @returns Route disposer.
*/
function registerRemoteHostsRoute(webServer, hub) {
	return webServer.register({
		kind: "exact",
		path: REMOTE_HOSTS_API_PATH,
		auth: "required",
		resource: async (_request, peer) => {
			if (peer?.principal.kind !== "owner") return Response.json({ error: "owner access required" }, { status: 403 });
			const body = { hosts: hub.listHosts().map(browserHost) };
			return Response.json(body, { headers: { "cache-control": "no-store" } });
		}
	});
}
/** Register owner-only project listing and creation endpoints. */
function registerRemoteProjectsRoutes(webServer, registry, remoteRoots) {
	const disposeList = webServer.register({
		kind: "exact",
		path: REMOTE_PROJECTS_API_PATH,
		auth: "required",
		resource: async (_request, peer) => {
			if (peer?.principal.kind !== "owner") return Response.json({ error: "owner access required" }, { status: 403 });
			const body = {
				projects: registry.browserViews(),
				remoteRoots
			};
			return Response.json(body, { headers: { "cache-control": "no-store" } });
		}
	});
	const disposeCreate = webServer.register({
		kind: "exact",
		path: REMOTE_PROJECTS_CREATE_API_PATH,
		auth: "required",
		handler: async (req, res, peer) => {
			if (peer?.principal.kind !== "owner") {
				sendJson(res, 403, { error: "owner access required" });
				return;
			}
			if (req.method !== "POST") {
				res.writeHead(405, {
					allow: "POST",
					"cache-control": "no-store"
				});
				res.end();
				return;
			}
			if (String(req.headers["content-type"]).split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
				sendJson(res, 415, { error: "content-type must be application/json" });
				return;
			}
			let input;
			try {
				input = parseCreateRemoteProject(await readBody(req));
			} catch (error) {
				sendJson(res, 400, { error: error instanceof Error ? error.message : "invalid request body" });
				return;
			}
			try {
				sendJson(res, 201, { project: await registry.createConnected(input.hostId, input.remotePath, input.title) });
			} catch (error) {
				const message = error instanceof Error ? error.message : "remote project creation failed";
				sendJson(res, /unknown host/u.test(message) ? 404 : /already exists|disconnected| is offline| is revoked/u.test(message) ? 409 : 400, { error: message });
			}
		}
	});
	return () => {
		disposeCreate();
		disposeList();
	};
}
function parseCreateRemoteProject(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("body must be an object");
	const input = value;
	const hostId = typeof input.hostId === "string" ? input.hostId.trim() : "";
	const remotePath = typeof input.remotePath === "string" ? input.remotePath.trim() : "";
	const title = typeof input.title === "string" ? input.title.trim() : void 0;
	if (hostId === "") throw new Error("hostId is required");
	if (remotePath === "") throw new Error("remotePath is required");
	if (title !== void 0 && title.length > 200) throw new Error("title must be 200 characters or fewer");
	return {
		hostId,
		remotePath,
		...title === void 0 || title === "" ? {} : { title }
	};
}
async function readBody(req, maxBytes = 32768) {
	let size = 0;
	const chunks = [];
	for await (const chunk of req) {
		const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		size += bytes.byteLength;
		if (size > maxBytes) throw new Error("request body is too large");
		chunks.push(bytes);
	}
	const text = Buffer.concat(chunks).toString("utf8");
	try {
		return JSON.parse(text);
	} catch {
		throw new Error("invalid JSON");
	}
}
function sendJson(res, status, body) {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store"
	});
	res.end(JSON.stringify(body));
}
// src/shell.ts
/** Quote one arbitrary string as a literal POSIX shell word. */
function shellQuote(value) {
	if (value.includes("\0")) throw new Error("shell arguments cannot contain NUL bytes");
	return `'${value.replaceAll("'", "'\\''")}'`;
}
// src/remoteProjects.ts
/**
* Remote-project registry and MCP integration: directories on enrolled hosts
* become first-class platform projects, with file tools routed through the
* hub's exec/file channels. Provided to dsh-mcp-workspace as the
* `mcpRemoteProjects` service.
* @module dsh-remote-hub/remoteProjects
*/
const READ_CHUNK = 524288;
function defaultRemoteProjectStorePath() {
	return join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "remote-hub", "remote-projects.json");
}
/** Join a project-relative POSIX path and reject lexical escapes. */
function joinRemote(base, relative) {
	if (relative.includes("\0")) throw new Error("project paths cannot contain NUL bytes");
	const root = posix.normalize(base);
	const target = posix.resolve(root, relative);
	if (target !== root && !target.startsWith(root === "/" ? "/" : `${root}/`)) throw new Error(`path escapes remote project root: ${relative}`);
	return target;
}
function normalizeRemotePath(path) {
	if (!path.startsWith("/")) throw new Error("remotePath must be absolute");
	if (/[\0\r\n]/u.test(path)) throw new Error("remotePath cannot contain NUL or newline characters");
	return posix.normalize(path);
}
/**
* Registry of remote projects plus the `mcpRemoteProjects` service handed to
* the MCP workspace plugin. Every file operation dispatches through the
* hub's OperationRouter on the owning host's live connection.
*/
var RemoteProjectRegistry = class {
	data = {
		version: 1,
		projects: []
	};
	hub;
	config;
	storePath;
	log;
	constructor(hub, config, storePath = defaultRemoteProjectStorePath(), log = () => void 0) {
		this.hub = hub;
		this.config = config;
		this.storePath = storePath;
		this.log = log;
		try {
			const parsed = JSON.parse(readFileSync(this.storePath, "utf8"));
			if (parsed.version === 1 && Array.isArray(parsed.projects)) this.data = parsed;
		} catch {}
	}
	list() {
		return this.data.projects;
	}
	get(projectId) {
		return this.data.projects.find((project) => project.id === projectId);
	}
	create(hostId, remotePath, title) {
		const host = this.hub.getHost(hostId);
		if (host === void 0) throw new Error(`unknown host ${hostId}`);
		if (host.state === "revoked") throw new Error(`host ${hostId} is revoked`);
		const normalizedPath = normalizeRemotePath(remotePath);
		if (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath)) throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(", ")}`);
		if (this.data.projects.some((project) => project.hostId === hostId && posix.normalize(project.remotePath) === normalizedPath)) throw new Error(`a remote project for ${normalizedPath} on this host already exists`);
		const record = {
			id: randomUUID(),
			title: title ?? normalizedPath.split("/").filter(Boolean).pop() ?? normalizedPath,
			hostId,
			remotePath: normalizedPath,
			createdAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		this.data = {
			version: 1,
			projects: [...this.data.projects, record]
		};
		this.save();
		this.log(`remote project created: ${record.id} ${host.label}:${record.remotePath}`);
		return record;
	}
	/** Validate an online remote directory before persisting a browser-created project. */
	async createConnected(hostId, remotePath, title) {
		const host = this.hub.getHost(hostId);
		if (host === void 0) throw new Error(`unknown host ${hostId}`);
		if (host.state !== "online") throw new Error(`host ${host.label} is ${host.state}`);
		const normalizedPath = normalizeRemotePath(remotePath);
		if (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath)) throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(", ")}`);
		const checked = await this.hub.exec(hostId, `if [ -d ${shellQuote(normalizedPath)} ]; then cd ${shellQuote(normalizedPath)} && pwd -P; else exit 1; fi`);
		const result = typeof checked === "object" && checked !== null ? checked : {};
		if (result.exitCode !== 0) throw new Error(`remote directory does not exist: ${normalizedPath}`);
		const canonicalPath = result.stdout?.replace(/\r?\n$/u, "");
		if (canonicalPath === void 0 || !canonicalPath.startsWith("/") || !underRoot(this.config.remoteRoots, canonicalPath)) throw new Error(`remote directory resolves outside the configured roots: ${normalizedPath}`);
		if (this.hub.getHost(hostId)?.state !== "online") throw new Error(`host ${host.label} disconnected during project creation`);
		const record = this.create(hostId, canonicalPath, title?.trim() || void 0);
		return this.browserView(record);
	}
	/** Browser projection of all persisted remote projects. */
	browserViews() {
		return this.data.projects.map((project) => this.browserView(project));
	}
	delete(projectId) {
		const before = this.data.projects.length;
		this.data = {
			version: 1,
			projects: this.data.projects.filter((project) => project.id !== projectId)
		};
		if (before === this.data.projects.length) return false;
		this.save();
		return true;
	}
	/** The service handed to dsh-mcp-workspace as ctx.mcpRemoteProjects. */
	service() {
		return new RemoteProjectsServiceImpl(this);
	}
	browserView(record) {
		return {
			...record,
			connectionState: this.hub.getHost(record.hostId)?.state ?? "offline"
		};
	}
	save() {
		mkdirSync(dirname(this.storePath), {
			recursive: true,
			mode: 448
		});
		const temp = `${this.storePath}.${process.pid}.tmp`;
		writeFileSync(temp, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 384 });
		renameSync(temp, this.storePath);
	}
};
/** Adapter exposing file operations for one remote project record. */
var RemoteFilesBackendImpl = class {
	registry;
	record;
	constructor(registry, record) {
		this.registry = registry;
		this.record = record;
	}
	get view() {
		const hostView = this.registry.hub.getHost(this.record.hostId);
		return {
			id: this.record.id,
			title: this.record.title,
			hostId: this.record.hostId,
			remotePath: this.record.remotePath,
			kind: "remote",
			connectionState: hostView?.state ?? "offline",
			createdAt: this.record.createdAt
		};
	}
	async readFile(path, offset, maxLines) {
		const absolute = joinRemote(this.record.remotePath, path);
		const raw = await this.registry.hub.readFile(this.record.hostId, absolute, {
			maxBytes: READ_CHUNK,
			scope: this.record.remotePath
		});
		const lines = Buffer.from(raw.content ?? "", "base64").toString("utf8").split("\n");
		const selected = lines.slice(offset, offset + maxLines);
		return {
			path,
			fromLine: offset + 1,
			toLine: offset + selected.length,
			content: selected.join("\n"),
			hasMore: offset + selected.length < lines.length,
			size: raw.bytes
		};
	}
	async listFiles(path, depth, limit) {
		const absolute = joinRemote(this.record.remotePath, path);
		const hub = this.registry.hub;
		const hostView = hub.getHost(this.record.hostId);
		if (hostView?.state !== "online") throw new Error(`host ${this.record.hostId} is ${hostView?.state ?? "offline"}; reconnect the daemon to list files`);
		const command = `find . -maxdepth ${String(depth)} -printf '%y %s %p\\n' 2>/dev/null | head -n ${String(limit + 1)}`;
		const lines = ((await hub.exec(this.record.hostId, command, {
			cwd: absolute,
			scope: this.record.remotePath
		})).stdout ?? "").split("\n").filter((line) => line.length > 0);
		const truncated = lines.length > limit;
		const projectPrefix = absolute === this.record.remotePath ? "" : absolute.slice(this.record.remotePath.length).replace(/^\/+/u, "");
		return {
			entries: lines.slice(0, limit).map((line) => {
				const kind = line.slice(0, 1);
				const space = line.indexOf(" ", 2);
				const size = Number(line.slice(2, space));
				const listedPath = line.slice(space + 1).replace(/^\.\/?/u, "");
				return {
					path: listedPath === "" ? projectPrefix || "." : posix.join(projectPrefix, listedPath),
					type: kind === "d" ? "dir" : "file",
					...Number.isFinite(size) && size >= 0 ? { size } : {}
				};
			}),
			truncated
		};
	}
};
/** Service object for the Cordis context property. */
var RemoteProjectsServiceImpl = class {
	registry;
	constructor(registry) {
		this.registry = registry;
	}
	async listProjects() {
		return this.registry.list().map((record) => {
			const hub = this.registry.hub;
			return {
				id: record.id,
				title: record.title,
				hostId: record.hostId,
				remotePath: record.remotePath,
				kind: "remote",
				connectionState: hub.getHost(record.hostId)?.state ?? "offline",
				createdAt: record.createdAt
			};
		});
	}
	async getBackend(projectId) {
		const record = this.registry.get(projectId);
		return record === void 0 ? void 0 : new RemoteFilesBackendImpl(this.registry, record);
	}
};
// src/tools.ts
/** MCP platform tools contributed by the remote-hub plugin. */
/** Shared dispatch guard: the host must exist, be online, and the path rooted. */
function guard(hub, config, hostId, ...paths) {
	if (hub.getHost(hostId) === void 0) throw new Error(`unknown host ${hostId}`);
	if (config.remoteRoots.length === 0) throw new Error("remote file/exec tools are disabled: configure remoteRoots on the remote-hub plugin");
	for (const path of paths) {
		if (!path.startsWith("/")) throw new Error(`path must be absolute: ${path}`);
		if (!underRoot(config.remoteRoots, path)) throw new Error(`path must resolve under one of: ${config.remoteRoots.join(", ")}`);
	}
}
function registerHubTools(registry, hub, config, remoteProjects) {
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
					command: `dsh-remote-daemon enroll --server ${shellQuote(server)} --token ${shellQuote(issued.token)}`,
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
		}),
		registry.registerPlatformTool({
			name: "remote_exec",
			description: "Execute a shell command on an enrolled, online remote host and return stdout/stderr/exitCode. cwd (when given) must be absolute and under the configured remoteRoots. Output truncated at 16 MiB per stream. Max runtime bounded by execTimeoutSeconds.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				command: z$1.string().min(1),
				cwd: z$1.string().optional(),
				deadlineMs: z$1.number().int().min(1e3).max(3e5).optional()
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const cwd = args.cwd === void 0 ? void 0 : String(args.cwd);
				const deadlineMs = args.deadlineMs === void 0 ? void 0 : Number(args.deadlineMs);
				guard(hub, config, hostId, ...cwd === void 0 ? [] : [cwd]);
				try {
					return await hub.exec(hostId, String(args.command), {
						cwd,
						deadlineMs
					});
				} catch (error) {
					throw new Error(`host ${hostId} exec failed: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
		}),
		registry.registerPlatformTool({
			name: "remote_read_file",
			description: "Read a remote file as base64 content. The path must be absolute and under the configured remoteRoots. Use offset/maxBytes for paging; size returns the bytes delivered.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				path: z$1.string().min(1),
				offset: z$1.number().int().min(0).optional(),
				maxBytes: z$1.number().int().min(1).max(16777216).optional()
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const path = String(args.path);
				const offset = args.offset === void 0 ? void 0 : Number(args.offset);
				const maxBytes = args.maxBytes === void 0 ? void 0 : Number(args.maxBytes);
				guard(hub, config, hostId, path);
				try {
					return await hub.readFile(hostId, path, {
						offset,
						maxBytes
					});
				} catch (error) {
					throw new Error(`host ${hostId} file read failed: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
		}),
		registry.registerPlatformTool({
			name: "remote_write_file",
			description: "Write a remote file atomically (temp + rename) with a returned sha256. The path must be absolute and under the configured remoteRoots. content is base64-encoded bytes.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				path: z$1.string().min(1),
				content: z$1.string().min(1).describe("base64-encoded file content"),
				mode: z$1.number().int().min(256).max(511).optional()
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const path = String(args.path);
				const mode = args.mode === void 0 ? void 0 : Number(args.mode);
				let content;
				try {
					content = Buffer.from(String(args.content), "base64");
				} catch {
					throw new Error("content must be valid base64");
				}
				if (content.byteLength === 0) throw new Error("content decodes to zero bytes; refusing an empty write");
				if (content.byteLength > 16777216) throw new Error("content exceeds the 16 MiB limit");
				guard(hub, config, hostId, path);
				try {
					return await hub.writeFile(hostId, path, content, { mode });
				} catch (error) {
					throw new Error(`host ${hostId} file write failed: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
		})
	];
	const projectTools = [];
	if (remoteProjects !== void 0) projectTools.push({
		name: "create_remote_project",
		description: "Register a remote directory as a first-class platform project. It appears in list_projects (kind \"remote\"), and list_files / read_file / project_info route through the host daemon. remotePath must be absolute and under the configured remoteRoots; createDirectory makes it on the host.",
		inputSchema: z$1.object({
			hostId: z$1.string(),
			remotePath: z$1.string().min(1),
			title: z$1.string().min(1).max(80).optional(),
			createDirectory: z$1.boolean().optional()
		}),
		handler: async (args) => {
			const hostId = String(args.hostId);
			const remotePath = String(args.remotePath);
			const title = args.title === void 0 ? void 0 : String(args.title);
			if (args.createDirectory === true) {
				guard(hub, config, hostId, remotePath);
				await hub.exec(hostId, `mkdir -p -m 755 -- ${shellQuote(remotePath)}`, {});
			}
			const record = remoteProjects.create(hostId, remotePath, title);
			return {
				projectId: record.id,
				title: record.title,
				hostId,
				remotePath: record.remotePath,
				kind: "remote"
			};
		}
	}, {
		name: "list_remote_projects",
		description: "List registered remote projects with host, path and connection state.",
		inputSchema: z$1.object({}),
		handler: async () => ({ projects: remoteProjects.list() })
	}, {
		name: "delete_remote_project",
		description: "Unregister a remote project (files on the host are not deleted).",
		inputSchema: z$1.object({ projectId: z$1.string() }),
		handler: async (args) => {
			const projectId = String(args.projectId);
			if (!remoteProjects.delete(projectId)) throw new Error(`unknown remote project ${projectId}`);
			return {
				projectId,
				deleted: true
			};
		}
	});
	const ptyTools = [
		{
			name: "remote_terminal_open",
			description: "Open an interactive PTY shell on an online remote host and return a terminalId. Write input with remote_terminal_write, read output with remote_terminal_read, close with remote_terminal_close.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				command: z$1.string().optional().describe("shell to run; default bash"),
				cols: z$1.number().int().min(10).max(500).optional(),
				rows: z$1.number().int().min(4).max(200).optional(),
				cwd: z$1.string().optional().describe("must be absolute and under the configured remoteRoots")
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const command = args.command === void 0 ? void 0 : String(args.command);
				const cols = args.cols === void 0 ? void 0 : Number(args.cols);
				const rows = args.rows === void 0 ? void 0 : Number(args.rows);
				const cwd = args.cwd === void 0 ? void 0 : String(args.cwd);
				if (cwd !== void 0) guard(hub, config, hostId, cwd);
				else if (hub.getHost(hostId) === void 0) throw new Error(`unknown host ${hostId}`);
				try {
					const { streamId } = await hub.openPty(hostId, {
						...command === void 0 ? {} : { command },
						...cols === void 0 ? {} : { cols },
						...rows === void 0 ? {} : { rows },
						...cwd === void 0 ? {} : { cwd }
					});
					return {
						hostId,
						terminalId: streamId
					};
				} catch (error) {
					throw new Error(`host ${hostId} pty open failed: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
		},
		{
			name: "remote_terminal_write",
			description: "Send input (keystrokes, commands) to an open remote terminal. End commands with \n (Enter).",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				terminalId: z$1.number().int().min(1),
				input: z$1.string().min(1)
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const terminalId = Number(args.terminalId);
				const input = String(args.input);
				if (hub.getHost(hostId) === void 0) throw new Error(`unknown host ${hostId}`);
				if (!hub.pty(hostId).write(terminalId, input)) throw new Error(`no open terminal ${terminalId} on host ${hostId}`);
				return {
					hostId,
					terminalId,
					written: input.length
				};
			}
		},
		{
			name: "remote_terminal_read",
			description: "Read output accumulated since the last read on an open remote terminal (ANSI escapes included).",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				terminalId: z$1.number().int().min(1)
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const terminalId = Number(args.terminalId);
				if (hub.getHost(hostId) === void 0) throw new Error(`unknown host ${hostId}`);
				try {
					return {
						hostId,
						terminalId,
						output: hub.pty(hostId).drain(terminalId)
					};
				} catch (error) {
					throw new Error(`${error instanceof Error ? error.message : String(error)} (terminal may have exited)`);
				}
			}
		},
		{
			name: "remote_terminal_resize",
			description: "Resize an open remote terminal.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				terminalId: z$1.number().int().min(1),
				cols: z$1.number().int().min(10).max(500),
				rows: z$1.number().int().min(4).max(200)
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const terminalId = Number(args.terminalId);
				if (hub.getHost(hostId) === void 0) throw new Error(`unknown host ${hostId}`);
				hub.pty(hostId).resize(terminalId, Number(args.cols), Number(args.rows));
				return {
					hostId,
					terminalId,
					resized: true
				};
			}
		},
		{
			name: "remote_terminal_close",
			description: "Close an open remote terminal.",
			inputSchema: z$1.object({
				hostId: z$1.string(),
				terminalId: z$1.number().int().min(1)
			}),
			handler: async (args) => {
				const hostId = String(args.hostId);
				const terminalId = Number(args.terminalId);
				if (hub.getHost(hostId) === void 0) throw new Error(`unknown host ${hostId}`);
				hub.pty(hostId).close(terminalId);
				return {
					hostId,
					terminalId,
					closed: true
				};
			}
		}
	];
	for (const tool of ptyTools) disposers.push(registry.registerPlatformTool(tool));
	for (const tool of projectTools) disposers.push(registry.registerPlatformTool(tool));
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
	const registry = new RemoteProjectRegistry(hub, resolved, resolved.remoteProjectStorePath ?? defaultRemoteProjectStorePath(), (message) => rawLogger.info(message));
	ctx.effect(() => ctx.provide("mcpRemoteProjects", registry.service()), "remote-hub: remote projects service");
	ctx.effect(() => registerRemoteHostsRoute(ctx.webServer, hub), "remote-hub: host list route");
	ctx.effect(() => registerRemoteProjectsRoutes(ctx.webServer, registry, resolved.remoteRoots), "remote-hub: browser project routes");
	ctx.effect(() => ctx.webServer.registerUpgrade({
		path: resolved.routePath,
		auth: "anonymous",
		handler: (req, socket, head) => {
			hub.handleUpgrade(req, socket, head);
		}
	}), `remote-hub: ${resolved.routePath}`);
	ctx.effect(() => registerHubTools(ctx.mcpWorkspaceExtensions, hub, resolved, registry), "remote-hub: MCP platform tools");
	rawLogger.info(`remote-hub listening at ${resolved.routePath}`);
}
export { Config, RemoteHub, RemoteProjectRegistry, apply, inject, name };

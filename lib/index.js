import { basename, dirname, join, posix, resolve } from "node:path";
import z from "@deepseek-ai/schemastery";
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { WebSocket, WebSocketServer } from "ws";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { Context } from "@deepseek-ai/cordis";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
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
	distributionDir: z.string(),
	distributionPath: z.string().default("/remote"),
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
// src/distribution.ts
/** Public, integrity-checked daemon installer distribution routes. */
const DISTRIBUTION_KIND = "dsh-remote-daemon/distribution";
const SERVER_PLACEHOLDER = "__DSH_REMOTE_SERVER__";
const PACKAGE_URL_PLACEHOLDER = "__DSH_REMOTE_PACKAGE_URL__";
const PACKAGE_SHA_PLACEHOLDER = "__DSH_REMOTE_PACKAGE_SHA256__";
function parseManifest(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("remote distribution manifest must be an object");
	const object = value;
	const kind = object.kind;
	const version = typeof object.version === "string" ? object.version : "";
	const packageFile = typeof object.packageFile === "string" ? object.packageFile : "";
	const sha256 = typeof object.sha256 === "string" ? object.sha256.toLowerCase() : "";
	if (kind !== DISTRIBUTION_KIND) throw new Error(`remote distribution manifest kind must be ${DISTRIBUTION_KIND}`);
	if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.test(version)) throw new Error("remote distribution manifest version is invalid");
	if (basename(packageFile) !== packageFile || !/^[+0-9A-Za-z._-]+\.tgz$/u.test(packageFile)) throw new Error("remote distribution packageFile must be a safe .tgz basename");
	if (!/^[0-9a-f]{64}$/u.test(sha256)) throw new Error("remote distribution manifest sha256 is invalid");
	return {
		kind,
		version,
		packageFile,
		sha256
	};
}
async function loadAssets(directory) {
	const manifestPath = join(directory, "manifest.json");
	const installerPath = join(directory, "install.sh");
	const [manifestStat, installerStat] = await Promise.all([stat(manifestPath), stat(installerPath)]);
	if (!manifestStat.isFile() || manifestStat.size > 65536) throw new Error("remote distribution manifest must be a regular file no larger than 64 KiB");
	if (!installerStat.isFile() || installerStat.size > 1048576) throw new Error("remote installer must be a regular file no larger than 1 MiB");
	const manifest = parseManifest(JSON.parse(await readFile(manifestPath, "utf8")));
	const packagePath = join(directory, manifest.packageFile);
	const packageStat = await stat(packagePath);
	if (!packageStat.isFile() || packageStat.size > 33554432) throw new Error("remote distribution package must be a regular file no larger than 32 MiB");
	const [installer, packageBuffer] = await Promise.all([readFile(installerPath, "utf8"), readFile(packagePath)]);
	for (const placeholder of [
		SERVER_PLACEHOLDER,
		PACKAGE_URL_PLACEHOLDER,
		PACKAGE_SHA_PLACEHOLDER
	]) if (!installer.includes(placeholder)) throw new Error(`remote installer is missing ${placeholder}`);
	if (createHash("sha256").update(packageBuffer).digest("hex") !== manifest.sha256) throw new Error("remote distribution package checksum does not match manifest");
	return {
		manifest,
		installer,
		package: Uint8Array.from(packageBuffer)
	};
}
var DistributionAssetLoader = class {
	directory;
	cached;
	loading;
	constructor(directory) {
		this.directory = directory;
	}
	async get() {
		const manifestStat = await stat(join(this.directory, "manifest.json"));
		const fingerprint = `${manifestStat.dev}:${manifestStat.ino}:${manifestStat.size}:${manifestStat.mtimeMs}`;
		if (this.cached?.fingerprint === fingerprint) return this.cached.assets;
		if (this.loading?.fingerprint === fingerprint) return this.loading.promise;
		const promise = loadAssets(this.directory);
		this.loading = {
			fingerprint,
			promise
		};
		try {
			const assets = await promise;
			this.cached = {
				fingerprint,
				assets
			};
			return assets;
		} finally {
			if (this.loading?.promise === promise) this.loading = void 0;
		}
	}
};
function publicPackageUrl(publicWsUrl, path) {
	const url = new URL(path, publicWsUrl);
	url.protocol = "https:";
	url.username = "";
	url.password = "";
	return url.toString();
}
function renderInstaller(template, server, packageUrl, sha256) {
	for (const value of [server, packageUrl]) if (value.includes("'") || /[\r\n]/u.test(value)) throw new Error("remote distribution URL cannot contain quotes or newlines");
	return template.replaceAll(SERVER_PLACEHOLDER, server).replaceAll(PACKAGE_URL_PLACEHOLDER, packageUrl).replaceAll(PACKAGE_SHA_PLACEHOLDER, sha256);
}
async function withAssets(loader, create) {
	try {
		return create(await loader.get());
	} catch {
		return Response.json({ error: "remote daemon distribution is unavailable" }, {
			status: 503,
			headers: { "cache-control": "no-store" }
		});
	}
}
/** Register anonymous installer, manifest, checksum and package endpoints. */
function registerDistributionRoutes(webServer, directory, path, publicWsUrl) {
	const loader = new DistributionAssetLoader(directory);
	const prefix = path.endsWith("/") ? path.slice(0, -1) : path;
	const installerPath = `${prefix}/install.sh`;
	const packagePath = `${prefix}/package.tgz`;
	const manifestPath = `${prefix}/manifest.json`;
	const checksumPath = `${prefix}/package.tgz.sha256`;
	const packageUrl = publicPackageUrl(publicWsUrl, packagePath);
	const disposers = [];
	try {
		disposers.push(webServer.register({
			kind: "exact",
			path: installerPath,
			auth: "anonymous",
			resource: async () => withAssets(loader, (loaded) => new Response(renderInstaller(loaded.installer, publicWsUrl, packageUrl, loaded.manifest.sha256), { headers: {
				"content-type": "text/x-shellscript; charset=utf-8",
				"cache-control": "no-store"
			} }))
		}));
		disposers.push(webServer.register({
			kind: "exact",
			path: manifestPath,
			auth: "anonymous",
			resource: async () => withAssets(loader, (loaded) => Response.json({
				kind: loaded.manifest.kind,
				version: loaded.manifest.version,
				packageFile: "package.tgz",
				packageUrl,
				sha256: loaded.manifest.sha256
			}, { headers: { "cache-control": "no-store" } }))
		}));
		disposers.push(webServer.register({
			kind: "exact",
			path: checksumPath,
			auth: "anonymous",
			resource: async () => withAssets(loader, (loaded) => new Response(`${loaded.manifest.sha256}  package.tgz\n`, { headers: {
				"content-type": "text/plain; charset=utf-8",
				"cache-control": "no-store"
			} }))
		}));
		disposers.push(webServer.register({
			kind: "exact",
			path: packagePath,
			auth: "anonymous",
			resource: async () => withAssets(loader, (loaded) => new Response(loaded.package, { headers: {
				"content-type": "application/gzip",
				"content-disposition": "attachment; filename=\"dsh-remote-daemon.tgz\"",
				"content-length": String(loaded.package.byteLength),
				"cache-control": "no-store",
				"x-content-type-options": "nosniff"
			} }))
		}));
	} catch (error) {
		for (const dispose of disposers.reverse()) dispose();
		throw error;
	}
	return () => {
		for (const dispose of disposers.reverse()) dispose();
	};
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
function appendTail(target, payload) {
	target.buf.push(payload);
	target.bytes += payload.byteLength;
	while (target.bytes > target.maxBytes && target.buf.length > 0) {
		target.truncated = true;
		const first = target.buf[0];
		const excess = target.bytes - target.maxBytes;
		if (first.byteLength <= excess) {
			target.buf.shift();
			target.bytes -= first.byteLength;
		} else {
			target.buf[0] = first.subarray(excess);
			target.bytes -= excess;
		}
	}
	if (target.truncated) while (target.buf.length > 0) {
		const first = target.buf[0];
		let offset = 0;
		while (offset < first.byteLength && (first[offset] & 192) === 128) offset += 1;
		if (offset === 0) break;
		target.bytes -= offset;
		if (offset < first.byteLength) {
			target.buf[0] = first.subarray(offset);
			break;
		}
		target.buf.shift();
	}
}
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
		const timer = setTimeout(() => this.cancel(ws, opId, /* @__PURE__ */ new Error("exec timed out")), timeout * 1e3);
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
				outputMaxBytes: options.maxBytes ?? 16777216,
				...options.signal === void 0 ? {} : { abortSignal: options.signal }
			};
			this.ops.set(opId, op);
			this.byStream.set(streamId, op);
			this.followAbort(ws, op);
			if (!this.ops.has(opId)) return;
			ws.send(JSON.stringify({
				type: "exec-request",
				streamId,
				operationId: opId,
				command,
				...options.cwd === void 0 ? {} : { cwd: options.cwd },
				...options.env === void 0 ? {} : { env: options.env },
				...options.deadlineMs === void 0 ? {} : { deadlineMs: options.deadlineMs },
				maxOutputBytes: options.maxBytes ?? 16777216,
				...options.roots === void 0 ? {} : { roots: options.roots },
				...options.scope === void 0 ? {} : { scope: options.scope }
			}));
		});
	}
	/** Create a file-read operation and collect the binary file data. */
	sendFileRead(ws, path, options = {}, timeout = 60) {
		const opId = randomUUID();
		const streamId = this.newStreamId();
		const timer = setTimeout(() => this.cancel(ws, opId, /* @__PURE__ */ new Error("file read timed out")), timeout * 1e3);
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
				path,
				data: {
					buf: [],
					bytes: 0,
					maxBytes: options.maxBytes ?? 16777216,
					truncated: false
				},
				...options.signal === void 0 ? {} : { abortSignal: options.signal }
			};
			this.ops.set(opId, op);
			this.byStream.set(streamId, op);
			this.followAbort(ws, op);
			if (!this.ops.has(opId)) return;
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
		const timer = setTimeout(() => this.cancel(ws, opId, /* @__PURE__ */ new Error("file write timed out")), timeout * 1e3);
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
				path,
				...options.signal === void 0 ? {} : { abortSignal: options.signal }
			};
			this.ops.set(opId, op);
			this.byStream.set(streamId, op);
			this.followAbort(ws, op);
			if (!this.ops.has(opId)) return;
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
				maxBytes: op.outputMaxBytes ?? 16777216,
				truncated: false
			};
			op.stderr = {
				buf: [],
				bytes: 0,
				maxBytes: op.outputMaxBytes ?? 16777216,
				truncated: false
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
				appendTail(target, payload);
				if (target.truncated) op.truncated = true;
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
	/** Reject every operation owned by a connection that is no longer usable. */
	close(error = /* @__PURE__ */ new Error("remote host disconnected")) {
		for (const opId of [...this.ops.keys()]) this.settle(opId, error, null);
		for (const session of [...this.ptySessions.values()]) {
			clearTimeout(session.timer);
			session.settleOpen(error);
			this.ptySessions.delete(session.streamId);
		}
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
	followAbort(ws, op) {
		if (op.abortSignal === void 0) return;
		const onAbort = () => {
			const reason = op.abortSignal?.reason;
			this.cancel(ws, op.operationId, reason instanceof Error ? reason : /* @__PURE__ */ new Error("operation aborted"));
		};
		op.onAbort = onAbort;
		op.abortSignal.addEventListener("abort", onAbort, { once: true });
		if (op.abortSignal.aborted) onAbort();
	}
	cancel(ws, opId, error) {
		const op = this.ops.get(opId);
		if (op === void 0) return;
		try {
			ws.send(JSON.stringify({
				type: "stream-abort",
				streamId: op.streamId,
				operationId: op.operationId
			}));
		} catch {}
		this.settle(opId, error, null);
	}
	settle(opId, error, terminal) {
		const op = this.ops.get(opId);
		if (op === void 0) return;
		this.ops.delete(opId);
		this.byStream.delete(op.streamId);
		this.pendingSends.delete(opId);
		clearTimeout(op.timer);
		if (op.abortSignal !== void 0 && op.onAbort !== void 0) op.abortSignal.removeEventListener("abort", op.onAbort);
		if (error !== null) {
			op.reject(error instanceof Error ? error : new Error(error));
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
			const hasChannelTruncation = typeof terminal.stdoutTruncated === "boolean" && typeof terminal.stderrTruncated === "boolean";
			op.resolve({
				operationId: opId,
				stdout,
				stderr,
				stdoutTruncated: op.stdout?.truncated === true || terminal.stdoutTruncated === true || !hasChannelTruncation && terminal.truncated === true,
				stderrTruncated: op.stderr?.truncated === true || terminal.stderrTruncated === true || !hasChannelTruncation && terminal.truncated === true,
				truncated: op.truncated || Boolean(terminal.truncated),
				exitCode: terminal.exitCode,
				signal: terminal.signal,
				timedOut: terminal.timedOut === true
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
			prior.router.close(/* @__PURE__ */ new Error(`host ${host.id} connection was superseded`));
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
		connection.router.close(/* @__PURE__ */ new Error(`host ${connection.host.id} disconnected`));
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
				projects: await registry.browserViews(),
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
// src/remoteAgentBackend.ts
/** Remote Agent tool backend over the daemon's outbound-WSS exec and file channels. */
const STAT_SCRIPT = String.raw`
const fs = require('node:fs')
const target = process.argv[1]
try {
  const info = fs.statSync(target, { bigint: true })
  const type = info.isDirectory() ? 'directory' : info.isFile() ? (info.size === 0n ? 'regular empty file' : 'regular file') : 'other'
  process.stdout.write('__DSH_STAT__' + type + '\t' + String(info.size) + '\t' + String(Number(info.mtimeNs) / 1e9) + '\t' + String(info.mtimeNs) + '\n')
} catch (error) {
  if (error && error.code === 'ENOENT') process.exit(44)
  throw error
}
`;
const PREPARE_PARENT_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [parentInput, rootInput] = process.argv.slice(1)
const root = fs.realpathSync(rootInput)
const contained = target => {
  const child = path.relative(root, target)
  return child === '' || (child !== '..' && !child.startsWith('..' + path.sep) && !path.isAbsolute(child))
}
let existing = parentInput
while (!fs.existsSync(existing)) {
  const next = path.dirname(existing)
  if (next === existing) break
  existing = next
}
if (!contained(fs.realpathSync(existing))) {
  process.stderr.write('parent resolves outside remote project root')
  process.exit(73)
}
fs.mkdirSync(parentInput, { recursive: true })
if (!contained(fs.realpathSync(parentInput))) {
  process.stderr.write('parent resolves outside remote project root')
  process.exit(73)
}
`;
const CONDITIONAL_WRITE_SCRIPT = String.raw`
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const [tempInput, targetInput, rootInput, kind, expected] = process.argv.slice(1)
const root = fs.realpathSync(rootInput)
const parent = fs.realpathSync(path.dirname(targetInput))
if (root !== '/' && parent !== root && !parent.startsWith(root + '/')) throw new Error('target parent escaped the remote workspace')
const temp = fs.realpathSync(tempInput)
if (path.dirname(temp) !== parent) throw new Error('staged write escaped the target directory')
const target = path.join(parent, path.basename(targetInput))
const lock = target + '.dsh-write-lock'
let locked = false
try {
  try {
    fs.mkdirSync(lock)
  } catch (error) {
    if (!(error && error.code === 'EEXIST') || Date.now() - fs.statSync(lock).mtimeMs < 60_000) throw error
    fs.rmSync(lock, { recursive: true, force: true })
    fs.mkdirSync(lock)
  }
  locked = true
  if (kind === 'absent') {
    try {
      fs.lstatSync(target)
      throw new Error('target already exists')
    } catch (error) {
      if (!(error && error.code === 'ENOENT')) throw error
    }
  } else {
    const info = fs.lstatSync(target)
    if (!info.isFile()) throw new Error('target is no longer a regular file')
    const actual = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')
    if (actual !== expected) throw new Error('target changed since it was read')
  }
  fs.renameSync(temp, target)
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error))
  process.exitCode = 73
} finally {
  try { fs.rmSync(temp, { force: true }) } catch {}
  if (locked) try { fs.rmdirSync(lock) } catch {}
}
`;
function trimTail(text, maxBytes) {
	const bytes = Buffer.from(text, "utf8");
	if (bytes.byteLength <= maxBytes) return {
		text,
		truncated: false
	};
	let start = bytes.byteLength - maxBytes;
	while (start < bytes.byteLength && ((bytes[start] ?? 0) & 192) === 128) start += 1;
	return {
		text: bytes.subarray(start).toString("utf8"),
		truncated: true
	};
}
function versionOf(stat) {
	return `${String(stat.size)}:${stat.mtimeIdentity ?? String(stat.mtimeMs)}`;
}
var RemoteAgentBackend = class {
	hub;
	binding;
	constructor(hub, binding) {
		this.hub = hub;
		this.binding = binding;
	}
	async stat(remotePath, signal) {
		const marker = "__DSH_STAT__";
		const result = await this.run(`node -e ${shellQuote(STAT_SCRIPT)} -- ${shellQuote(remotePath)}`, {
			cwd: this.binding.remotePath,
			timeoutMs: 1e4,
			maxBytes: 8192,
			...signal === void 0 ? {} : { signal }
		});
		if (result.exitCode === 44) return void 0;
		if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `cannot stat "${remotePath}"`);
		const line = result.stdout.split("\n").find((value) => value.startsWith(marker));
		if (line === void 0) throw new Error(`invalid stat response for "${remotePath}"`);
		const [description, rawSize, rawMtime, mtimeIdentity] = line.slice(12).split("	");
		const size = Number(rawSize);
		const mtimeMs = Number(rawMtime) * 1e3;
		if (!Number.isFinite(size) || !Number.isFinite(mtimeMs)) throw new Error(`invalid stat response for "${remotePath}"`);
		return {
			type: description === "directory" ? "dir" : description === "regular file" || description === "regular empty file" ? "file" : description === "symbolic link" ? "symlink" : "other",
			size,
			mtimeMs,
			...mtimeIdentity === void 0 ? {} : { mtimeIdentity }
		};
	}
	async readBytes(remotePath, maxBytes, signal) {
		const raw = await this.hub.readFile(this.binding.hostId, remotePath, {
			maxBytes,
			scope: this.binding.remotePath,
			...signal === void 0 ? {} : { signal }
		});
		if (raw.truncated === true || (raw.bytes ?? 0) > maxBytes) throw new Error(`cannot read "${remotePath}": file exceeds ${String(maxBytes)} bytes`);
		return Buffer.from(raw.content ?? "", "base64");
	}
	async writeText(remotePath, content, condition, signal) {
		const parent = posix.dirname(remotePath);
		const prepared = await this.run(`node -e ${shellQuote(PREPARE_PARENT_SCRIPT)} -- ${shellQuote(parent)} ${shellQuote(this.binding.remotePath)}`, {
			cwd: this.binding.remotePath,
			timeoutMs: 3e4,
			maxBytes: 8192,
			...signal === void 0 ? {} : { signal }
		});
		if (prepared.exitCode !== 0) throw new Error(prepared.stderr.trim() || `cannot create parent directory "${parent}"`);
		const temp = posix.join(parent, `.dsh-write-${randomUUID()}.tmp`);
		if ((await this.hub.writeFile(this.binding.hostId, temp, Buffer.from(content, "utf8"), {
			scope: this.binding.remotePath,
			...signal === void 0 ? {} : { signal }
		})).committed !== true) throw new Error(`remote write could not be staged for "${remotePath}"`);
		let committed;
		try {
			committed = await this.run(`node -e ${shellQuote(CONDITIONAL_WRITE_SCRIPT)} -- ${shellQuote(temp)} ${shellQuote(remotePath)} ${shellQuote(this.binding.remotePath)} ${condition.kind} ${shellQuote(condition.kind === "sha256" ? condition.value : "")}`, {
				cwd: this.binding.remotePath,
				timeoutMs: 3e4,
				maxBytes: 8192,
				...signal === void 0 ? {} : { signal }
			});
		} finally {
			await this.run(`rm -f -- ${shellQuote(temp)}`, {
				cwd: this.binding.remotePath,
				timeoutMs: 1e4,
				maxBytes: 8192
			}).catch(() => void 0);
		}
		if (committed.exitCode !== 0) {
			const error = new Error(committed.stderr.trim() || `remote write condition failed for "${remotePath}"`);
			error.code = condition.kind === "absent" ? "FS_NOT_OBSERVED" : "FS_STALE_VERSION";
			throw error;
		}
	}
	async run(command, options) {
		try {
			const raw = await this.hub.exec(this.binding.hostId, command, {
				cwd: options.cwd,
				scope: this.binding.remotePath,
				deadlineMs: options.timeoutMs,
				timeout: Math.max(1, Math.ceil(options.timeoutMs / 1e3) + 2),
				maxBytes: options.maxBytes,
				...options.signal === void 0 ? {} : { signal: options.signal }
			});
			const stdout = trimTail(raw.stdout ?? "", options.maxBytes);
			const stderr = trimTail(raw.stderr ?? "", options.maxBytes);
			return {
				stdout: stdout.text,
				stderr: stderr.text,
				stdoutTruncated: stdout.truncated || raw.stdoutTruncated === true || raw.truncated === true,
				stderrTruncated: stderr.truncated || raw.stderrTruncated === true || raw.truncated === true,
				exitCode: typeof raw.exitCode === "number" ? raw.exitCode : null,
				signal: typeof raw.signal === "string" ? raw.signal : null,
				timedOut: raw.timedOut === true,
				aborted: false
			};
		} catch (error) {
			if (options.signal?.aborted === true) return {
				stdout: "",
				stderr: "",
				stdoutTruncated: false,
				stderrTruncated: false,
				exitCode: null,
				signal: null,
				timedOut: false,
				aborted: true
			};
			if (/timed out/iu.test(error instanceof Error ? error.message : String(error))) return {
				stdout: "",
				stderr: "",
				stdoutTruncated: false,
				stderrTruncated: false,
				exitCode: null,
				signal: null,
				timedOut: true,
				aborted: false
			};
			throw error;
		}
	}
};
// src/workspaceBindings.ts
/** Native DSH placeholder workspaces bound to directories on remote hosts. */
const META_FILE = ".dsh-remote-workspace.json";
function defaultRemoteWorkspaceRoot() {
	return join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "remote-hub", "workspaces");
}
function pathKey(input) {
	let current = resolve(input);
	const missing = [];
	while (true) try {
		current = join(realpathSync.native(current), ...missing);
		break;
	} catch {
		const parent = dirname(current);
		if (parent === current) break;
		missing.unshift(basename(current));
		current = parent;
	}
	return current.replace(/[\\/]+$/u, "");
}
/** Lexical key for namespace ownership; deliberately does not follow symlinks. */
function lexicalPathKey(input) {
	const key = resolve(input).replace(/\\/gu, "/").replace(/\/+$/u, "");
	return process.platform === "win32" ? key.toLowerCase() : key;
}
/** Namespace-prefix test: `root` owns `candidate` at or below itself. */
function hasPrefix(rootKey, candidateKey) {
	return candidateKey === rootKey || candidateKey.startsWith(`${rootKey}/`);
}
function normalizeRemotePath$1(input) {
	if (!input.startsWith("/")) throw new Error("remote path must be absolute");
	if (/[\0\r\n]/u.test(input)) throw new Error("remote path cannot contain NUL or newline characters");
	return posix.normalize(input);
}
function insideRemoteRoot(root, target) {
	return target === root || root === "/" || target.startsWith(`${root}/`);
}
/** Map model paths to the remote execution world and reject project-root escapes. */
function toRemotePath(binding, input) {
	if (input === "") throw new Error("remote path must not be empty");
	const absolute = resolve(input);
	const local = pathKey(binding.localPath);
	const localCandidate = pathKey(absolute);
	const relativeLocal = localCandidate === local ? "" : localCandidate.startsWith(`${local}/`) ? localCandidate.slice(local.length + 1).replace(/\\/gu, "/") : void 0;
	const root = normalizeRemotePath$1(binding.remotePath);
	const remote = normalizeRemotePath$1(relativeLocal !== void 0 ? posix.resolve(root, relativeLocal) : posix.resolve(root, input));
	if (!insideRemoteRoot(root, remote)) throw new Error(`path escapes remote project root: ${input}`);
	return remote;
}
function relativeToRemoteRoot(binding, remotePath) {
	const root = binding.remotePath.replace(/\/+$/u, "") || "/";
	if (remotePath === root) return ".";
	if (root === "/") return remotePath.slice(1);
	return remotePath.startsWith(`${root}/`) ? remotePath.slice(root.length + 1) : remotePath;
}
/** Durable local placeholders let native DSH sessions carry remote bindings in SessionHeader.cwd. */
var RemoteWorkspaceBindings = class {
	root;
	constructor(root = defaultRemoteWorkspaceRoot()) {
		this.root = root;
	}
	pathFor(projectId) {
		if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(projectId)) throw new Error(`invalid remote project id: ${projectId}`);
		return join(this.root, projectId);
	}
	/** Classify the reserved local placeholder namespace without trusting binding metadata or symlinks. */
	ownsLocalPath(input) {
		if (input === void 0 || input === "") return false;
		return hasPrefix(lexicalPathKey(this.root), lexicalPathKey(input)) || hasPrefix(pathKey(this.root), pathKey(input));
	}
	ensure(input) {
		const localPath = this.pathFor(input.projectId);
		mkdirSync(localPath, {
			recursive: true,
			mode: 448
		});
		const binding = {
			...input,
			localPath
		};
		const meta = {
			kind: "dsh-remote-hub/workspace",
			version: 1,
			projectId: input.projectId,
			hostId: input.hostId,
			remotePath: input.remotePath,
			title: input.title,
			createdAt: input.createdAt
		};
		const file = join(localPath, META_FILE);
		const temp = join(localPath, `.${META_FILE}.${randomUUID()}.tmp`);
		try {
			writeFileSync(temp, `${JSON.stringify(meta, null, 2)}\n`, { mode: 384 });
			renameSync(temp, file);
		} finally {
			try {
				rmSync(temp, { force: true });
			} catch {}
		}
		return binding;
	}
	remove(projectId) {
		rmSync(this.pathFor(projectId), {
			recursive: true,
			force: true
		});
	}
	resolve(cwd) {
		if (cwd === void 0 || cwd === "") return void 0;
		let current = pathKey(cwd);
		const root = pathKey(this.root);
		if (current !== root && !current.startsWith(`${root}/`)) return void 0;
		for (let depth = 0; depth < 64; depth += 1) {
			const binding = this.read(current);
			if (binding !== void 0) return binding;
			if (current === root) return void 0;
			const parent = dirname(current);
			if (parent === current) return void 0;
			current = parent;
		}
	}
	read(localPath) {
		const file = join(localPath, META_FILE);
		if (!existsSync(file)) return void 0;
		try {
			const meta = JSON.parse(readFileSync(file, "utf8"));
			if (meta.kind !== "dsh-remote-hub/workspace" || meta.version !== 1 || typeof meta.projectId !== "string" || typeof meta.hostId !== "string" || typeof meta.remotePath !== "string" || typeof meta.title !== "string" || typeof meta.createdAt !== "string") return void 0;
			return {
				projectId: meta.projectId,
				localPath,
				hostId: meta.hostId,
				remotePath: normalizeRemotePath$1(meta.remotePath),
				title: meta.title,
				createdAt: meta.createdAt
			};
		} catch {
			return;
		}
	}
};
// src/remoteAgentTools.ts
/** Agent-scoped replacements that keep native DSH tool schemas while executing on a remote project. */
const READ_MAX_BYTES$1 = 33554432;
const READ_MAX_LINE_LENGTH = 2e3;
const READ_WINDOW_MAX_BYTES = 51200;
const SEARCH_MAX_BYTES = 16777216;
const SEARCH_TIMEOUT_MS = 6e4;
const BASH_DEFAULT_TIMEOUT_MS = 12e4;
const BASH_MAX_TIMEOUT_MS = 6e5;
const BASH_MAX_OUTPUT_BYTES = 65536;
const GLOB_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const root = process.argv[1]
const skipped = new Set(['.git', '.svn', '.hg'])
const rows = []
function walk(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isDirectory() && skipped.has(item.name)) continue
    const full = path.join(dir, item.name)
    if (item.isDirectory()) walk(full)
    else if (item.isFile()) {
      try { rows.push({ path: full, mtime: fs.statSync(full).mtimeMs }) } catch {}
    }
  }
}
walk(root)
process.stdout.write(JSON.stringify(rows))
`;
const GREP_FALLBACK_SCRIPT = String.raw`
const fs = require('node:fs')
const pathModule = require('node:path')
const [pattern, includeSource, includePath, root] = process.argv.slice(1)
let matcher
let include
try {
  matcher = new RegExp(pattern, 'u')
  include = includeSource === '' ? undefined : new RegExp(includeSource, 'u')
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
const chunks = []
process.stdin.on('data', chunk => chunks.push(chunk))
process.stdin.on('end', () => {
  const paths = Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean)
  let emitted = 0
  outer: for (const path of paths) {
    const relative = path === root ? pathModule.basename(path) : path.slice(root.replace(/\/+$/, '').length + 1)
    const includeTarget = includePath === '1' ? relative : pathModule.basename(path)
    if (include !== undefined && !include.test(includeTarget)) continue
    let bytes
    try { bytes = fs.readFileSync(path) } catch { continue }
    if (bytes.includes(0)) continue
    const lines = bytes.toString('utf8').split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].replace(/\r$/, '')
      if (!matcher.test(line)) continue
      const record = path + '\0' + String(index + 1) + ':' + line + '\n'
      const size = Buffer.byteLength(record)
      if (emitted + size > 16 * 1024 * 1024) {
        process.exitCode = 75
        break outer
      }
      process.stdout.write(record)
      emitted += size
    }
  }
})
`;
var RemoteFsError = class extends Error {
	code;
	constructor(message, code) {
		super(message);
		this.code = code;
		this.name = "FsError";
	}
};
function readLimitOf(tool) {
	const params = tool?.parameters ?? {};
	const description = params.properties?.limit?.description ?? params.limit?.description;
	const parsed = Number(/Defaults to (\d+)\./u.exec(String(description ?? ""))?.[1]);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : 2e3;
}
function bashOutputAcceptsCwd(tool) {
	const schema = (tool?.output)?.schema;
	if (schema === void 0) return true;
	const foreground = (Array.isArray(schema.oneOf) ? schema.oneOf : [schema]).find((branch) => branch.properties?.kind?.const === "foreground");
	return foreground !== void 0 && (foreground.properties?.cwd !== void 0 || foreground.additionalProperties !== false);
}
function fsTarget(binding, remotePath) {
	return {
		targetKey: `remote://${binding.hostId}${remotePath}`,
		displayPath: remotePath
	};
}
function decodeText(bytes, remotePath, action) {
	if (bytes.includes(0)) throw new RemoteFsError(`cannot ${action} "${remotePath}": binary file`, "FS_NOT_TEXT");
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		throw new RemoteFsError(`cannot ${action} "${remotePath}": not valid UTF-8 text`, "FS_NOT_TEXT");
	}
}
function normalizeText(text) {
	return text.replace(/\r\n/gu, "\n");
}
function positiveInteger(value, name) {
	if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
	return value;
}
async function remoteRead(env, args, exec) {
	if (args.file_path.trim() === "") throw new Error("file_path must be a non-empty string");
	const offset = args.offset === void 0 ? 1 : positiveInteger(args.offset, "offset");
	const limit = args.limit === void 0 ? env.readLimit : positiveInteger(args.limit, "limit");
	if (limit > env.readLimit) throw new Error(`limit must be less than or equal to ${String(env.readLimit)}`);
	const remotePath = toRemotePath(env.binding, args.file_path);
	const info = await env.backend.stat(remotePath, exec.signal);
	if (info === void 0) {
		env.observe(remotePath, { kind: "absent" }, exec);
		throw new RemoteFsError(`cannot read "${remotePath}": not found`, "FS_NOT_FOUND");
	}
	if (info.type !== "file") throw new RemoteFsError(`cannot read "${remotePath}": not a regular file`, "FS_NOT_REGULAR_FILE");
	const rawLines = decodeText(await env.backend.readBytes(remotePath, READ_MAX_BYTES$1, exec.signal), remotePath, "read").split("\n");
	if (rawLines.at(-1) === "") rawLines.pop();
	if (offset > rawLines.length && !(rawLines.length === 0 && offset === 1)) throw new RemoteFsError(`offset ${String(offset)} is out of range for "${remotePath}" (${String(rawLines.length)} lines)`, "FS_NOT_FOUND");
	const lines = [];
	let retainedBytes = 0;
	for (let index = offset - 1; index < rawLines.length && lines.length < limit; index += 1) {
		let line = rawLines[index].replace(/\r$/u, "");
		if (line.length > READ_MAX_LINE_LENGTH) line = `${line.slice(0, READ_MAX_LINE_LENGTH)}... (line truncated to ${String(READ_MAX_LINE_LENGTH)} chars)`;
		const bytes = Buffer.byteLength(line, "utf8") + (lines.length === 0 ? 0 : 1);
		if (retainedBytes + bytes > READ_WINDOW_MAX_BYTES) break;
		retainedBytes += bytes;
		lines.push({
			number: index + 1,
			text: line
		});
	}
	env.observe(remotePath, {
		kind: "present",
		version: versionOf(info)
	}, exec);
	return {
		path: remotePath,
		offset,
		lines,
		totalLines: rawLines.length
	};
}
async function assertWritable(env, exec, remotePath, args) {
	if (args.sandbox_permissions !== void 0) throw new RemoteFsError("sandbox escalation is not available in remote workspaces; the remote daemon enforces its own permissions", "FS_SANDBOX_DENIED");
	const mode = await env.sandboxMode(exec);
	if (mode === "read-only") throw new RemoteFsError(`[sandbox: file access denied under read-only mode] cannot modify "${remotePath}"`, "FS_SANDBOX_DENIED");
	if (mode === "workspace-write") {
		const root = env.binding.remotePath.replace(/\/+$/u, "") || "/";
		if (root !== "/" && remotePath !== root && !remotePath.startsWith(`${root}/`)) throw new RemoteFsError(`[sandbox: file access denied under workspace-write mode] "${remotePath}" is outside the remote workspace ${root}`, "FS_SANDBOX_DENIED");
	}
}
function remediate(error, remotePath) {
	const code = error?.code;
	if (code === "FS_NOT_OBSERVED") return new RemoteFsError(`cannot modify "${remotePath}": file has not been read — read the file, then retry`, code);
	if (code === "FS_STALE_VERSION") return new RemoteFsError(`${error.message} — re-read the file, then retry`, code);
	return error;
}
async function baseline(env, remotePath, info, signal) {
	if (info === void 0 || info.type !== "file" || info.size > READ_MAX_BYTES$1) return void 0;
	return await env.backend.readBytes(remotePath, READ_MAX_BYTES$1, signal);
}
function baselineText(bytes) {
	if (bytes === void 0 || bytes.includes(0)) return null;
	try {
		return normalizeText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch {
		return null;
	}
}
function sha256(bytes) {
	return createHash("sha256").update(bytes).digest("hex");
}
async function remoteWrite(env, args, exec) {
	if (args.file_path.trim() === "") throw new Error("file_path must be a non-empty string");
	const remotePath = toRemotePath(env.binding, args.file_path);
	await assertWritable(env, exec, remotePath, args);
	try {
		const intent = await env.intent("fs/write-intent", remotePath, exec);
		const existing = await env.backend.stat(remotePath, exec.signal);
		if (existing !== void 0 && existing.type !== "file") throw new RemoteFsError(`cannot write "${remotePath}": not a regular file`, "FS_NOT_REGULAR_FILE");
		if (intent?.kind === "replaceIfVersion" && (existing === void 0 || versionOf(existing) !== intent.version)) throw new RemoteFsError(`cannot write "${remotePath}": file changed since it was read`, "FS_STALE_VERSION");
		if (intent?.kind === "createIfAbsent" && existing !== void 0) throw new RemoteFsError(`cannot overwrite existing "${remotePath}" without reading it first`, "FS_NOT_OBSERVED");
		const before = await baseline(env, remotePath, existing, exec.signal);
		if (existing !== void 0 && before === void 0) throw new RemoteFsError(`cannot safely replace "${remotePath}": file exceeds the remote write comparison limit`, "FS_STALE_VERSION");
		if (existing !== void 0) {
			const confirmed = await env.backend.stat(remotePath, exec.signal);
			if (confirmed === void 0 || versionOf(confirmed) !== versionOf(existing)) throw new RemoteFsError(`cannot write "${remotePath}": file changed while it was being prepared`, "FS_STALE_VERSION");
		}
		await env.backend.writeText(remotePath, args.content, before === void 0 ? { kind: "absent" } : {
			kind: "sha256",
			value: sha256(before)
		}, exec.signal);
		const afterInfo = await env.backend.stat(remotePath, exec.signal);
		if (afterInfo !== void 0) env.observe(remotePath, {
			kind: "present",
			version: versionOf(afterInfo)
		}, exec);
		return {
			path: remotePath,
			operation: existing === void 0 ? "create" : "update",
			before: existing === void 0 ? null : baselineText(before),
			after: normalizeText(args.content)
		};
	} catch (error) {
		throw remediate(error, remotePath);
	}
}
function occurrenceCount(content, search) {
	let count = 0;
	let at = 0;
	while ((at = content.indexOf(search, at)) !== -1) {
		count += 1;
		at += search.length;
	}
	return count;
}
async function remoteEdit(env, args, exec) {
	if (args.file_path.trim() === "") throw new Error("file_path must be a non-empty string");
	if (args.old_string === "") throw new Error("old_string must be a non-empty string");
	if (args.old_string === args.new_string) throw new Error("old_string and new_string must differ");
	const remotePath = toRemotePath(env.binding, args.file_path);
	await assertWritable(env, exec, remotePath, args);
	try {
		const intent = await env.intent("fs/edit-intent", remotePath, exec);
		const existing = await env.backend.stat(remotePath, exec.signal);
		if (existing === void 0 || intent?.version !== void 0 && versionOf(existing) !== intent.version) throw new RemoteFsError(`cannot edit "${remotePath}": file changed since it was read`, "FS_STALE_VERSION");
		if (existing.type !== "file") throw new RemoteFsError(`cannot edit "${remotePath}": not a regular file`, "FS_NOT_REGULAR_FILE");
		const bytes = await env.backend.readBytes(remotePath, READ_MAX_BYTES$1, exec.signal);
		const confirmed = await env.backend.stat(remotePath, exec.signal);
		if (confirmed === void 0 || versionOf(confirmed) !== versionOf(existing)) throw new RemoteFsError(`cannot edit "${remotePath}": file changed while it was being read`, "FS_STALE_VERSION");
		const original = decodeText(bytes, remotePath, "edit");
		const crlf = original.includes("\r\n");
		const before = normalizeText(original);
		const oldString = normalizeText(args.old_string);
		const newString = normalizeText(args.new_string);
		const count = occurrenceCount(before, oldString);
		if (count === 0) throw new RemoteFsError(`old_string was not found in "${remotePath}"`, "FS_EDIT_NOT_FOUND");
		if (count > 1 && args.replace_all !== true) throw new RemoteFsError(`old_string matched ${String(count)} times in "${remotePath}"; provide a more specific old_string or set replace_all to true`, "FS_AMBIGUOUS_EDIT");
		const after = args.replace_all === true ? before.split(oldString).join(newString) : before.replace(oldString, newString);
		await env.backend.writeText(remotePath, crlf ? after.replace(/\n/gu, "\r\n") : after, {
			kind: "sha256",
			value: sha256(bytes)
		}, exec.signal);
		const afterInfo = await env.backend.stat(remotePath, exec.signal);
		if (afterInfo !== void 0) env.observe(remotePath, {
			kind: "present",
			version: versionOf(afterInfo)
		}, exec);
		return {
			path: remotePath,
			before,
			after
		};
	} catch (error) {
		throw remediate(error, remotePath);
	}
}
function splitBrace(pattern) {
	let start = -1;
	let depth = 0;
	for (let index = 0; index < pattern.length; index += 1) {
		const char = pattern[index];
		if (char === "{") {
			if (depth === 0) start = index;
			depth += 1;
		} else if (char === "}" && depth > 0) {
			depth -= 1;
			if (depth !== 0 || start === -1) continue;
			const body = pattern.slice(start + 1, index);
			const alternatives = [];
			let partStart = 0;
			let partDepth = 0;
			for (let bodyIndex = 0; bodyIndex < body.length; bodyIndex += 1) if (body[bodyIndex] === "{") partDepth += 1;
			else if (body[bodyIndex] === "}") partDepth -= 1;
			else if (body[bodyIndex] === "," && partDepth === 0) {
				alternatives.push(body.slice(partStart, bodyIndex));
				partStart = bodyIndex + 1;
			}
			if (alternatives.length === 0) return void 0;
			alternatives.push(body.slice(partStart));
			return {
				before: pattern.slice(0, start),
				alternatives,
				after: pattern.slice(index + 1)
			};
		}
	}
}
function expandBraces(pattern) {
	const brace = splitBrace(pattern);
	if (brace === void 0) return [pattern];
	return brace.alternatives.flatMap((alternative) => expandBraces(`${brace.before}${alternative}${brace.after}`));
}
function globExpression(pattern) {
	let expression = "";
	for (let index = 0; index < pattern.length; index += 1) {
		const char = pattern[index];
		if (char === "*" && pattern[index + 1] === "*") {
			expression += pattern[index + 2] === "/" ? "(?:.*/)?" : ".*";
			index += pattern[index + 2] === "/" ? 2 : 1;
		} else if (char === "*") expression += "[^/]*";
		else if (char === "?") expression += "[^/]";
		else if (char === "[") {
			const close = pattern.indexOf("]", index + 1);
			if (close === -1) expression += "\\[";
			else {
				const raw = pattern.slice(index + 1, close);
				const negated = raw.startsWith("!") || raw.startsWith("^");
				const body = (negated ? raw.slice(1) : raw).replace(/\\/gu, "\\\\");
				expression += `[${negated ? "^" : ""}${body}]`;
				index = close;
			}
		} else expression += char.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
	}
	return expression;
}
function globToRegExp(pattern) {
	const expressions = expandBraces(pattern).map(globExpression);
	return new RegExp(`^(?:${expressions.join("|")})$`, "u");
}
async function remoteGlob(env, args, exec) {
	if (args.pattern.trim() === "") throw new Error("pattern must be a non-empty string");
	const root = args.path === void 0 ? env.binding.remotePath : toRemotePath(env.binding, args.path);
	const info = await env.backend.stat(root, exec.signal);
	if (info === void 0) throw new RemoteFsError(`cannot search "${root}": not found`, "FS_NOT_FOUND");
	if (info.type !== "dir") throw new RemoteFsError(`cannot search "${root}": not a directory`, "FS_NOT_DIRECTORY");
	const command = `node -e ${shellQuote(GLOB_SCRIPT)} -- ${shellQuote(root)}`;
	const run = await env.backend.run(command, {
		cwd: root,
		timeoutMs: SEARCH_TIMEOUT_MS,
		maxBytes: SEARCH_MAX_BYTES,
		signal: exec.signal
	});
	if (run.aborted) throw new Error("glob aborted");
	if (run.timedOut) throw new Error("glob timed out; narrow the pattern or path");
	if (run.stdoutTruncated) throw new Error("glob output exceeded the remote result limit; narrow the pattern or path");
	if (run.exitCode !== 0) throw new Error(`glob failed: ${run.stderr.trim() || "remote traversal failed"}`);
	const pattern = args.pattern.replace(/^\.\//u, "");
	const matcher = globToRegExp(pattern);
	const anchored = pattern.includes("/");
	let listed;
	try {
		listed = JSON.parse(run.stdout);
	} catch {
		throw new Error("glob failed: remote host returned an invalid file listing");
	}
	const found = listed.filter((item) => {
		const relative = item.path.slice(root === "/" ? 1 : root.length + 1);
		return matcher.test(anchored ? relative : posix.basename(item.path));
	});
	found.sort((left, right) => right.mtime - left.mtime || left.path.localeCompare(right.path));
	return {
		root: args.path === void 0 ? "." : relativeToRemoteRoot(env.binding, root),
		paths: found.map((item) => relativeToRemoteRoot(env.binding, item.path))
	};
}
async function remoteGrep(env, args, exec) {
	if (args.pattern === "") throw new Error("pattern must be a non-empty string");
	const root = args.path === void 0 ? env.binding.remotePath : toRemotePath(env.binding, args.path);
	const info = await env.backend.stat(root, exec.signal);
	if (info === void 0) throw new RemoteFsError(`cannot search "${root}": not found`, "FS_NOT_FOUND");
	const include = args.include === void 0 ? "" : `--glob ${shellQuote(args.include)} `;
	const includeMatcher = args.include === void 0 ? "" : globToRegExp(args.include).source;
	const includePath = args.include?.includes("/") === true ? "1" : "0";
	const fallback = `find ${shellQuote(root)} \\( -name .git -o -name .svn -o -name .hg \\) -prune -o -type f -print0 2>/dev/null | node -e ${shellQuote(GREP_FALLBACK_SCRIPT)} -- ${shellQuote(args.pattern)} ${shellQuote(includeMatcher)} ${includePath} ${shellQuote(root)}`;
	const command = `if command -v rg >/dev/null 2>&1; then rg --no-heading --with-filename --line-number --null --color never --no-messages ${include}-e ${shellQuote(args.pattern)} -- ${shellQuote(root)}; else ${fallback}; fi`;
	const run = await env.backend.run(command, {
		cwd: info.type === "dir" ? root : posix.dirname(root),
		timeoutMs: SEARCH_TIMEOUT_MS,
		maxBytes: SEARCH_MAX_BYTES,
		signal: exec.signal
	});
	if (run.aborted) throw new Error("grep aborted");
	if (run.timedOut) throw new Error("grep timed out; narrow the pattern or path");
	if (run.stdoutTruncated || run.exitCode === 75) throw new Error("grep output exceeded the remote result limit; narrow the pattern or path");
	if (run.exitCode !== 0 && run.exitCode !== 1) throw new Error(`grep failed: ${run.stderr.trim() || "invalid pattern"}`);
	const matches = [];
	let cursor = 0;
	while (cursor < run.stdout.length) {
		const nul = run.stdout.indexOf("\0", cursor);
		if (nul === -1) break;
		const end = run.stdout.indexOf("\n", nul + 1);
		const recordEnd = end === -1 ? run.stdout.length : end;
		const rest = run.stdout.slice(nul + 1, recordEnd);
		const colon = rest.indexOf(":");
		const lineNumber = Number(rest.slice(0, colon));
		if (colon !== -1 && Number.isInteger(lineNumber)) matches.push({
			path: relativeToRemoteRoot(env.binding, run.stdout.slice(cursor, nul)),
			lineNumber,
			line: rest.slice(colon + 1).replace(/\r$/u, "")
		});
		cursor = recordEnd + 1;
	}
	return { matches };
}
async function remoteBash(env, args, exec) {
	if (typeof args.command !== "string" || args.command.trim() === "") throw new Error("invalid command: expected a non-empty string");
	if (typeof args.description !== "string" || args.description.trim() === "") throw new Error("invalid description: expected a non-empty string");
	if (args.run_in_background === true) throw new Error("run_in_background is not supported for remote projects yet; use nohup and inspect its log instead");
	if (args.sandbox_permissions !== void 0) throw new Error("sandbox escalation is not available in remote workspaces");
	const sandboxMode = await env.sandboxMode(exec);
	if (sandboxMode === "read-only") throw new Error("[sandbox: file access denied under read-only mode] remote commands are disabled");
	if (sandboxMode === "workspace-write") throw new Error("[sandbox: command execution denied under workspace-write mode] remote shells cannot enforce workspace-only filesystem access; use Full access explicitly");
	const requestedTimeout = args.timeoutMs === void 0 ? BASH_DEFAULT_TIMEOUT_MS : positiveInteger(args.timeoutMs, "timeoutMs");
	const timeoutMs = Math.min(requestedTimeout, BASH_MAX_TIMEOUT_MS);
	const cwd = args.workdir === void 0 ? env.binding.remotePath : toRemotePath(env.binding, args.workdir);
	const run = await env.backend.run(args.command, {
		cwd,
		timeoutMs,
		maxBytes: BASH_MAX_OUTPUT_BYTES,
		signal: exec.signal
	});
	if (run.aborted) throw exec.signal.reason instanceof Error ? exec.signal.reason : /* @__PURE__ */ new Error("aborted");
	return {
		kind: "foreground",
		cwd,
		exitCode: run.exitCode,
		signal: run.signal,
		timedOut: run.timedOut,
		aborted: false,
		timeoutMs,
		stdout: {
			text: run.stdout,
			truncated: run.stdoutTruncated
		},
		stderr: {
			text: run.stderr,
			truncated: run.stderrTruncated
		}
	};
}
function remotePrompt(binding, hostLabel) {
	return [
		`This session is bound to the remote project "${binding.title}" on ${hostLabel}, rooted at ${binding.remotePath}.`,
		"The read, write, edit, glob, grep, and bash tools operate on that remote host through its connected daemon, not on this DSH host.",
		`Use POSIX paths absolute under ${binding.remotePath}, or paths relative to that remote project root.`,
		`The local directory ${binding.localPath} is only a DSH workspace binding; never store project files there.`,
		"Remote bash runs in a fresh shell for each call. run_in_background is unavailable; use nohup with an explicit log file when necessary."
	].join("\n");
}
/** Mount remote routing for new and already-live Agents; local workspaces remain untouched. */
function mountRemoteAgentTools(ctx, registry, log) {
	const cordis = ctx;
	const scopes = /* @__PURE__ */ new Map();
	const modeScopes = /* @__PURE__ */ new Map();
	const attaching = /* @__PURE__ */ new Map();
	const disposed = /* @__PURE__ */ new WeakSet();
	const modeRepairs = /* @__PURE__ */ new Set();
	let stopping = false;
	const hasLocalPtc = (agent) => {
		const presets = cordis.get("agentPresets");
		return (presets?.composedPreset(agent.ctx) ?? agent.session.header.agentPreset) === "ptc" || presets?.serviceFor(agent, "ptcRuntime") !== void 0;
	};
	const selectRemoteMode = async (agent) => {
		if (stopping || disposed.has(agent) || !hasLocalPtc(agent)) return;
		const binding = registry.bindingForCwd(agent.session.header.cwd);
		if (binding === void 0) return;
		const presets = cordis.get("agentPresets");
		if (presets === void 0) throw new Error("remote workspaces require the agentPresets service to replace unsupported PTC mode");
		await presets.select(agent, "standard");
		log.info(`remote project ${binding.projectId}: changed blank Session ${agent.session.id ?? "?"} from PTC to Standard mode`);
	};
	const attach = async (agent) => {
		if (stopping || disposed.has(agent) || scopes.has(agent)) return;
		const pending = attaching.get(agent);
		if (pending !== void 0) return await pending;
		const task = attachOnce(agent);
		attaching.set(agent, task);
		try {
			await task;
		} finally {
			attaching.delete(agent);
		}
	};
	const attachOnce = async (agent) => {
		const binding = registry.bindingForCwd(agent.session.header.cwd);
		if (binding === void 0) return;
		if (!modeScopes.has(agent)) {
			const modeScope = agent.ctx.inject(["tools"], (scoped) => {
				scoped.tools.guard((exec) => {
					if (exec.name === "run_code" || hasLocalPtc(exec.agent ?? agent)) return "remote projects do not support host-local PTC execution; use a new Standard-mode session in this remote project";
				});
			});
			modeScopes.set(agent, modeScope);
			await modeScope;
		}
		await selectRemoteMode(agent);
		const fiber = agent.ctx.inject(["tools", "systemPrompt"], (scoped) => {
			const backend = new RemoteAgentBackend(registry.hub, binding);
			const environment = {
				binding,
				backend,
				readLimit: readLimitOf(scoped.tools.get("read", agent)),
				sandboxMode: async (exec) => {
					const policy = cordis.get("sandboxPolicy");
					return exec.agent === void 0 ? void 0 : policy?.resolve({ session: exec.agent.session }).mode;
				},
				observe: (remotePath, observation, exec) => {
					cordis.emit("fs/observed", fsTarget(binding, remotePath), observation, exec);
				},
				intent: async (event, remotePath, exec) => cordis.waterfall === void 0 ? void 0 : await cordis.waterfall(event, fsTarget(binding, remotePath), exec, () => void 0)
			};
			const guard = (exec) => {
				const current = registry.bindingForCwd(exec.agent?.session.header.cwd);
				if (current === void 0 || pathKey(current.localPath) !== pathKey(binding.localPath)) throw new Error("this session is no longer bound to the remote project; start a new session in that project");
			};
			const wrap = (name, execute) => {
				const builtin = scoped.tools.get(name, agent);
				if (builtin === void 0) return false;
				scoped.tools.register({
					...builtin,
					execute: async (args, rawExec) => {
						const exec = rawExec;
						guard(exec);
						return await execute(args, exec);
					}
				});
				return true;
			};
			const routed = [];
			const route = (name, execute) => {
				if (!wrap(name, execute)) throw new Error(`remote project ${binding.projectId}: required tool ${name} is unavailable`);
				routed.push(name);
			};
			route("read", async (args, exec) => await remoteRead(environment, args, exec));
			route("write", async (args, exec) => await remoteWrite(environment, args, exec));
			route("edit", async (args, exec) => await remoteEdit(environment, args, exec));
			route("glob", async (args, exec) => await remoteGlob(environment, args, exec));
			route("grep", async (args, exec) => await remoteGrep(environment, args, exec));
			const keepCwd = bashOutputAcceptsCwd(scoped.tools.get("bash", agent));
			route("bash", async (args, exec) => {
				const value = await remoteBash(environment, args, exec);
				if (keepCwd) return value;
				const { cwd: _cwd, ...compatible } = value;
				return compatible;
			});
			for (const name of ["apply_patch", "read_image"]) {
				if (scoped.tools.get(name, agent) === void 0) continue;
				scoped.tools.restrict({ deny: [name] });
				routed.push(`hide ${name}`);
			}
			scoped.systemPrompt.section({
				name: "remote-hub:workspace",
				order: scoped.systemPrompt.getSectionOrder("TOOL_READ") - 10,
				text: remotePrompt(binding, registry.hub.getHost(binding.hostId)?.label ?? binding.hostId),
				retirement: "The session is no longer bound to a remote project."
			});
			log.info(`remote project ${binding.projectId}: routed Agent tools ${routed.join(", ") || "none"} (${agent.session.id ?? "?"})`);
		});
		if (stopping || disposed.has(agent)) {
			await fiber.dispose();
			return;
		}
		scopes.set(agent, fiber);
		await fiber;
	};
	const detach = async (agent) => {
		disposed.add(agent);
		await attaching.get(agent)?.catch(() => void 0);
		const fibers = [scopes.get(agent), modeScopes.get(agent)].filter((fiber) => fiber !== void 0);
		scopes.delete(agent);
		modeScopes.delete(agent);
		for (const fiber of fibers) try {
			await fiber.dispose();
		} catch (error) {
			log.warn(`remote Agent tool cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	};
	const onCreated = cordis.on("agent/created", async (payload) => {
		const agent = payload?.agent;
		if (agent !== void 0) await attach(agent);
	});
	const onDisposed = cordis.on("agent/disposed", (payload) => {
		const agent = payload?.agent;
		if (agent !== void 0) detach(agent);
	});
	const onPresetSelected = cordis.on("agent-preset/selected", (sessionId, preset) => {
		if (stopping || preset === "standard") return;
		const agents = cordis.get("agents");
		const agent = agents?.get?.(String(sessionId)) ?? agents?.list?.().find((item) => item.session.id === sessionId);
		if (agent === void 0) return;
		const repair = selectRemoteMode(agent).catch((error) => {
			log.warn(`could not restore Standard mode for remote Session ${agent.session.id ?? "?"}: ${error instanceof Error ? error.message : String(error)}`);
		});
		modeRepairs.add(repair);
		repair.finally(() => {
			modeRepairs.delete(repair);
		});
	}, { global: true });
	try {
		const agents = cordis.get("agents");
		for (const agent of agents?.list?.() ?? []) attach(agent).catch((error) => {
			log.warn(`could not route a live Agent to its remote workspace: ${error instanceof Error ? error.message : String(error)}`);
		});
	} catch (error) {
		log.warn(`could not scan live Agents for remote workspaces: ${error instanceof Error ? error.message : String(error)}`);
	}
	return async () => {
		stopping = true;
		onCreated();
		onDisposed();
		onPresetSelected();
		await Promise.allSettled([...modeRepairs]);
		await Promise.allSettled([...attaching.values()]);
		await Promise.all([.../* @__PURE__ */ new Set([...scopes.keys(), ...modeScopes.keys()])].map(async (agent) => await detach(agent)));
	};
}
// src/remoteWorkspaceGuards.ts
/** Fail-closed guards for DSH's generic Files and Terminal surfaces in remote workspaces. */
function unavailable(kind) {
	return kind === "files" ? new RemoteError("remote-hub/files-unavailable", "Files is unavailable for Remote Hub workspaces", {}) : new RemoteError("remote-hub/terminal-unavailable", "Terminal is unavailable for Remote Hub workspaces", {});
}
/** Provider selected by TerminalController before any local executable lookup or process allocation. */
function denyingSubprocessRuntime() {
	return {
		resolveExecutable: async () => {
			throw unavailable("terminal");
		},
		terminalEnvironment: async () => {
			throw unavailable("terminal");
		},
		spawn: () => {
			throw unavailable("terminal");
		},
		spawnTerminal: async () => {
			throw unavailable("terminal");
		}
	};
}
/**
* Install the denying `subprocess` provider for one Agent's scope.
*
* A bare `agent.ctx.provide('subprocess', …)` throws: by `agent/created` the
* preset subtree below the agent scope already resolved the root-realm
* LocalSubprocessRuntime, and one isolate label admits only one provider.
* The scope fiber's context shares its isolate table with the plugin entry
* above it, so instead we give that fiber its own table — the same relation
* `ctx.isolate()` creates, applied to a fiber whose plugins already mounted —
* and provide under a fresh per-Agent label. Reads through the Agent's chain
* (TerminalController's `agent.ctx.get('subprocess')`, preset consumers under
* the scope) then resolve the denying runtime, while every other fiber keeps
* the root-realm implementation.
* @param agentCtx - the Agent scope context (`agent.ctx`).
* @returns the provider disposer; the label is dropped with it.
*/
function shadowSubprocess(agentCtx) {
	const isolate = Context.isolate;
	const fiberCtx = agentCtx.fiber.ctx;
	const parentTable = fiberCtx[isolate];
	if (parentTable === void 0) throw new Error("remote workspace guard: Agent scope context has no isolate table");
	const table = Object.create(parentTable);
	Object.defineProperty(fiberCtx, isolate, {
		value: table,
		configurable: true
	});
	const label = Symbol("dsh-remote-hub/agent-subprocess");
	table["subprocess"] = label;
	const dispose = agentCtx.provide("subprocess", denyingSubprocessRuntime());
	return async () => {
		try {
			await Promise.resolve(dispose instanceof Function ? dispose() : dispose);
		} finally {
			if (table["subprocess"] === label) delete table["subprocess"];
			if (Object.getOwnPropertyNames(table).length === 0 && Object.getOwnPropertySymbols(table).length === 0) delete fiberCtx[isolate];
		}
	};
}
/**
* Block generic host-local file/process APIs for native Sessions backed by a remote daemon.
* Remote Agent tools keep using RemoteAgentBackend and are not affected by this subprocess shadow.
*/
function mountRemoteWorkspaceGuards(rawContext, registry, log) {
	const ctx = rawContext;
	const guardedSessions = /* @__PURE__ */ new Set();
	const subprocessScopes = /* @__PURE__ */ new Map();
	let stopping = false;
	const isRemoteAgent = (agent) => {
		const sessionId = agent.session.id ?? agent.id;
		return sessionId !== void 0 && guardedSessions.has(sessionId) || registry.ownsLocalWorkspacePath(agent.session.header.cwd);
	};
	const install = (agent) => {
		if (stopping || subprocessScopes.has(agent) || !isRemoteAgent(agent)) return;
		const sessionId = agent.session.id ?? agent.id;
		if (sessionId === void 0) throw new Error("remote workspace Agent has no Session identity");
		guardedSessions.add(sessionId);
		try {
			const dispose = shadowSubprocess(agent.ctx);
			subprocessScopes.set(agent, dispose);
		} catch (error) {
			log.warn(`remote Session ${sessionId}: could not shadow the subprocess provider: ${error instanceof Error ? error.message : String(error)}`);
		}
		(async () => {
			for (const terminal of ctx.terminalController.list(sessionId)) await ctx.terminalController.close(agent, terminal.id);
		})().catch((error) => {
			log.warn(`remote Session ${sessionId}: could not close an existing local terminal: ${error instanceof Error ? error.message : String(error)}`);
		});
	};
	const lookupDispose = ctx.typert.lookups.configure("workspaceFileScope", async (sessionId) => {
		const scope = await ctx.workspaceFiles.scopeOf(sessionId);
		if (scope !== void 0 && (guardedSessions.has(sessionId) || scope.roots.some((binding) => binding.host.kind === "local" && registry.ownsLocalWorkspacePath(binding.rootDir)))) {
			guardedSessions.add(sessionId);
			throw unavailable("files");
		}
		return scope;
	});
	const onSidebarAccess = ctx.on("dsh-better-sidebar/workspace-access", ((request, next) => {
		if (!guardedSessions.has(request.sessionId) && !registry.ownsLocalWorkspacePath(request.workspaceRoot) && !registry.ownsLocalWorkspacePath(request.cwd)) return next();
		guardedSessions.add(request.sessionId);
		return Promise.reject(unavailable("files"));
	}), { global: true });
	const onCreated = ctx.on("agent/created", ((payload) => {
		if (payload?.agent !== void 0) install(payload.agent);
	}));
	const onDisposed = ctx.on("agent/disposed", ((payload) => {
		const agent = payload?.agent;
		if (agent === void 0) return;
		const dispose = subprocessScopes.get(agent);
		if (dispose === void 0) return;
		subprocessScopes.delete(agent);
		const sessionId = agent.session.id ?? agent.id;
		if (sessionId !== void 0) guardedSessions.delete(sessionId);
		dispose().catch((error) => {
			log.warn(`remote terminal guard cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
		});
	}));
	const onDirectoryAccess = ctx.on("working-directory/access", ((request, next) => {
		if (request.path !== null && (isRemoteAgent(request.agent) || registry.ownsLocalWorkspacePath(request.path))) return Promise.reject(unavailable("files"));
		return next();
	}));
	try {
		const agents = ctx.get("agents");
		for (const agent of agents?.list?.() ?? []) install(agent);
	} catch (error) {
		log.warn(`could not install remote workspace guards on live Agents: ${error instanceof Error ? error.message : String(error)}`);
	}
	return async () => {
		stopping = true;
		onSidebarAccess();
		onCreated();
		onDisposed();
		onDirectoryAccess();
		await lookupDispose();
		const results = await Promise.allSettled([...subprocessScopes.values()].map(async (dispose) => {
			await dispose();
		}));
		subprocessScopes.clear();
		const errors = results.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
		if (errors.length > 0) throw new AggregateError(errors, "Remote workspace guard cleanup failed");
	};
}
// src/remoteProjectLifecycle.ts
/** Synchronous post-durability observation; no method replacement or nested Workspace mutation. */
function mountRemoteProjectLifecycle(ctx, registry) {
	return ctx.on("domain/changed", (change) => {
		if (change.domain === "workspace" && change.table === "workspaces" && change.operation === "deleted") registry.workspaceDeleted(change.key);
	}, { global: true });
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
const READ_MAX_BYTES = 33554432;
const VALIDATE_DIRECTORY_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [targetInput, ...rootInputs] = process.argv.slice(1)
try {
  const target = fs.realpathSync(targetInput)
  if (!fs.statSync(target).isDirectory()) process.exit(1)
  for (const rootInput of rootInputs) {
    let root
    try { root = fs.realpathSync(rootInput) } catch { continue }
    const child = path.relative(root, target)
    if (child === '' || (child !== '..' && !child.startsWith('..' + path.sep) && !path.isAbsolute(child))) {
      process.stdout.write(target + '\n')
      process.exit(0)
    }
  }
  process.exit(73)
} catch {
  process.exit(1)
}
`;
const LIST_FILES_SCRIPT = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [root, rawDepth, rawLimit] = process.argv.slice(1)
const maxDepth = Number(rawDepth)
const limit = Number(rawLimit)
const entries = []
function walk(dir, relative, depth) {
  if (entries.length > limit || depth > maxDepth) return
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const childRelative = relative === '' ? item.name : path.join(relative, item.name)
    const full = path.join(dir, item.name)
    let info
    try { info = fs.lstatSync(full) } catch { continue }
    entries.push({ path: childRelative.split(path.sep).join('/'), type: item.isDirectory() ? 'dir' : 'file', size: info.size })
    if (entries.length > limit) return
    if (item.isDirectory()) walk(full, childRelative, depth + 1)
  }
}
walk(root, '', 1)
process.stdout.write(JSON.stringify(entries))
`;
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
	workspaces;
	bindings;
	workspaceProjects = /* @__PURE__ */ new Map();
	removedProjects = /* @__PURE__ */ new Set();
	constructor(hub, config, workspaces, storePath = defaultRemoteProjectStorePath(), log = () => void 0, bindings = new RemoteWorkspaceBindings()) {
		this.hub = hub;
		this.config = config;
		this.workspaces = workspaces;
		this.storePath = storePath;
		this.log = log;
		this.bindings = bindings;
		try {
			const parsed = JSON.parse(readFileSync(this.storePath, "utf8"));
			if (parsed.version === 1 && Array.isArray(parsed.projects)) this.data = parsed;
		} catch {}
		const nativeByPath = new Map(workspaces.list().map((workspace) => [pathKey(workspaces.environments.mainDirectory(workspace.defaultEnvironmentId)), workspace]));
		const next = {
			version: 1,
			projects: this.data.projects.flatMap((record) => {
				const workspace = nativeByPath.get(pathKey(bindings.pathFor(record.id)));
				if (record.workspaceId !== void 0 && record.workspaceId !== workspace?.id && record.defaultEnvironmentId !== void 0 && workspaces.environments.get(record.defaultEnvironmentId) === void 0) {
					this.removedProjects.add(record.id);
					return [];
				}
				if (record.workspaceId !== void 0) this.workspaceProjects.set(record.workspaceId, record.id);
				if (workspace === void 0 || record.workspaceId !== void 0 && record.workspaceId !== workspace.id) return [record];
				this.workspaceProjects.set(String(workspace.id), record.id);
				return [{
					...record,
					workspaceId: String(workspace.id),
					defaultEnvironmentId: String(workspace.defaultEnvironmentId)
				}];
			})
		};
		if (JSON.stringify(next) !== JSON.stringify(this.data)) this.save(next);
		this.data = next;
		for (const projectId of this.removedProjects) bindings.remove(projectId);
	}
	list() {
		return this.data.projects;
	}
	get(projectId) {
		return this.data.projects.find((project) => project.id === projectId);
	}
	async create(hostId, remotePath, title) {
		return await this.createProject(hostId, remotePath, title, false);
	}
	async createProject(hostId, remotePath, title, canonicalValidated) {
		const host = this.hub.getHost(hostId);
		if (host === void 0) throw new Error(`unknown host ${hostId}`);
		if (host.state === "revoked") throw new Error(`host ${hostId} is revoked`);
		const normalizedPath = normalizeRemotePath(remotePath);
		if (!canonicalValidated && (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath))) throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(", ")}`);
		this.assertAvailable(hostId, normalizedPath);
		const record = {
			id: randomUUID(),
			title: title ?? normalizedPath.split("/").filter(Boolean).pop() ?? normalizedPath,
			hostId,
			remotePath: normalizedPath,
			createdAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		let view;
		try {
			const created = await this.browserView(record);
			if (created === void 0 || this.removedProjects.has(record.id)) throw new Error("remote project Workspace was removed during creation");
			view = created;
			this.assertAvailable(hostId, normalizedPath);
		} catch (error) {
			await this.removeWorkspace(record.id).catch(() => void 0);
			throw error;
		}
		const workspace = this.workspaces.list().find((item) => item.id === view.workspaceId);
		if (workspace === void 0) throw new Error("remote project Workspace was removed during creation");
		const next = {
			version: 1,
			projects: [...this.data.projects, {
				...record,
				workspaceId: view.workspaceId,
				defaultEnvironmentId: String(workspace.defaultEnvironmentId)
			}]
		};
		try {
			this.save(next);
		} catch (error) {
			await this.removeWorkspace(record.id).catch((cleanupError) => {
				this.log(`remote project ${record.id}: rollback failed: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
			});
			throw error;
		}
		this.data = next;
		this.log(`remote project created: ${record.id} ${host.label}:${record.remotePath}`);
		return view;
	}
	/** Validate an online remote directory before persisting a browser-created project. */
	async createConnected(hostId, remotePath, title) {
		const host = this.hub.getHost(hostId);
		if (host === void 0) throw new Error(`unknown host ${hostId}`);
		if (host.state !== "online") throw new Error(`host ${host.label} is ${host.state}`);
		const normalizedPath = normalizeRemotePath(remotePath);
		if (this.config.remoteRoots.length === 0 || !underRoot(this.config.remoteRoots, normalizedPath)) throw new Error(`remotePath must resolve under one of: ${this.config.remoteRoots.join(", ")}`);
		const matchingRoots = this.config.remoteRoots.filter((root) => underRoot([root], normalizedPath));
		const checked = await this.hub.exec(hostId, `node -e ${shellQuote(VALIDATE_DIRECTORY_SCRIPT)} -- ${shellQuote(normalizedPath)} ${matchingRoots.map(shellQuote).join(" ")}`);
		const result = typeof checked === "object" && checked !== null ? checked : {};
		if (result.exitCode === 73) throw new Error(`remote directory resolves outside the configured roots: ${normalizedPath}`);
		if (result.exitCode !== 0) throw new Error(`remote directory does not exist: ${normalizedPath}`);
		const canonicalPath = result.stdout?.replace(/\r?\n$/u, "");
		if (canonicalPath === void 0 || !canonicalPath.startsWith("/")) throw new Error(`remote directory returned an invalid canonical path: ${normalizedPath}`);
		if (this.hub.getHost(hostId)?.state !== "online") throw new Error(`host ${host.label} disconnected during project creation`);
		return await this.createProject(hostId, canonicalPath, title?.trim() || void 0, true);
	}
	/** Browser projection of all persisted remote projects, each backed by a native DSH Workspace. */
	async browserViews() {
		return (await Promise.all(this.data.projects.map(async (project) => await this.browserView(project)))).filter((view) => view !== void 0);
	}
	/** Consume only a committed native removal; never re-enter the Workspace write queue from its notification. */
	workspaceDeleted(workspaceId) {
		const projectId = this.workspaceProjects.get(workspaceId) ?? this.data.projects.find((project) => project.workspaceId === workspaceId)?.id;
		if (projectId === void 0) return;
		this.workspaceProjects.delete(workspaceId);
		this.removedProjects.add(projectId);
		const projects = this.data.projects.filter((project) => project.id !== projectId);
		if (projects.length === this.data.projects.length) return;
		this.data = {
			version: 1,
			projects
		};
		this.save(this.data);
		this.bindings.remove(projectId);
	}
	/** Resolve a Session cwd back to an active remote project that owns it. */
	bindingForCwd(cwd) {
		const binding = this.bindings.resolve(cwd);
		const record = binding === void 0 ? void 0 : this.get(binding.projectId);
		if (binding === void 0 || record === void 0) return void 0;
		if (record.hostId !== binding.hostId || record.remotePath !== binding.remotePath) return void 0;
		return binding;
	}
	/** Identify the reserved placeholder namespace even when its metadata is absent or invalid. */
	ownsLocalWorkspacePath(path) {
		return this.bindings.ownsLocalPath(path);
	}
	/** Project projection shared with the platform MCP endpoint. */
	async remoteView(projectId) {
		const record = this.get(projectId);
		if (record === void 0) return void 0;
		const browser = await this.browserView(record);
		if (browser === void 0) return void 0;
		return {
			id: browser.id,
			title: browser.title,
			hostId: browser.hostId,
			remotePath: browser.remotePath,
			workspaceId: browser.workspaceId,
			kind: "remote",
			connectionState: browser.connectionState,
			createdAt: browser.createdAt
		};
	}
	async rename(projectId, title) {
		const record = this.get(projectId);
		if (record === void 0) throw new Error(`unknown remote project ${projectId}`);
		const normalizedTitle = title.trim();
		if (normalizedTitle === "") throw new Error("remote project title cannot be empty");
		const updated = {
			...record,
			title: normalizedTitle
		};
		const next = {
			version: 1,
			projects: this.data.projects.map((project) => project.id === projectId ? updated : project)
		};
		this.save(next);
		this.data = next;
		const view = await this.browserView(updated);
		if (view === void 0) throw new Error(`unknown remote project ${projectId}`);
		return view;
	}
	async delete(projectId) {
		const before = this.data;
		const projects = before.projects.filter((project) => project.id !== projectId);
		if (projects.length === before.projects.length) return false;
		const next = {
			version: 1,
			projects
		};
		this.save(next);
		this.data = next;
		try {
			await this.removeWorkspace(projectId);
		} catch (error) {
			if (this.removedProjects.has(projectId)) throw error;
			try {
				this.save(before);
				this.data = before;
			} catch (rollbackError) {
				this.log(`remote project ${projectId}: persistence rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
			}
			this.log(`remote project ${projectId}: native Workspace cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
			throw error;
		}
		return true;
	}
	/** The service handed to dsh-mcp-workspace as ctx.mcpRemoteProjects. */
	service() {
		return new RemoteProjectsServiceImpl(this);
	}
	assertAvailable(hostId, normalizedPath) {
		if (this.data.projects.some((project) => project.hostId === hostId && posix.normalize(project.remotePath) === normalizedPath)) throw new Error(`a remote project for ${normalizedPath} on this host already exists`);
	}
	async removeWorkspace(projectId) {
		const localPath = this.bindings.pathFor(projectId);
		let workspaceId = [...this.workspaceProjects].find(([, owner]) => owner === projectId)?.[0];
		if (workspaceId === void 0) try {
			workspaceId = (await this.workspaces.resolveByPath(localPath))?.id;
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
		}
		if (workspaceId !== void 0) {
			if (!await this.workspaces.delete(workspaceId) && this.workspaces.list().some((workspace) => workspace.id === workspaceId)) throw new Error(`native Workspace ${workspaceId} could not be deleted`);
			this.workspaceProjects.delete(workspaceId);
		}
		this.bindings.remove(projectId);
	}
	async browserView(record) {
		if (this.removedProjects.has(record.id)) return void 0;
		const binding = this.bindings.ensure({
			projectId: record.id,
			hostId: record.hostId,
			remotePath: record.remotePath,
			title: record.title,
			createdAt: record.createdAt
		});
		let existing;
		try {
			existing = await this.workspaces.resolveByPath(binding.localPath);
		} catch (error) {
			if (this.removedProjects.has(record.id)) return void 0;
			throw error;
		}
		if (this.removedProjects.has(record.id)) return void 0;
		if (record.workspaceId !== void 0 && record.workspaceId !== existing?.id) return;
		const workspace = existing ?? await this.workspaces.create(binding.localPath, record.title);
		this.workspaceProjects.set(String(workspace.id), record.id);
		if (!this.workspaces.list().some((item) => item.id === workspace.id)) return;
		if (this.removedProjects.has(record.id)) return void 0;
		const current = this.get(record.id);
		if (current !== void 0 && current.workspaceId !== workspace.id) {
			const next = {
				version: 1,
				projects: this.data.projects.map((project) => project.id === record.id ? {
					...project,
					workspaceId: String(workspace.id),
					defaultEnvironmentId: String(workspace.defaultEnvironmentId)
				} : project)
			};
			this.save(next);
			this.data = next;
		}
		return {
			id: record.id,
			title: record.title,
			hostId: record.hostId,
			remotePath: record.remotePath,
			createdAt: record.createdAt,
			workspaceId: String(workspace.id),
			connectionState: this.hub.getHost(record.hostId)?.state ?? "offline"
		};
	}
	save(data) {
		mkdirSync(dirname(this.storePath), {
			recursive: true,
			mode: 448
		});
		const temp = `${this.storePath}.${process.pid}.${randomUUID()}.tmp`;
		try {
			writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 384 });
			renameSync(temp, this.storePath);
		} finally {
			try {
				rmSync(temp, { force: true });
			} catch {}
		}
	}
};
/** Adapter exposing file operations for one remote project record. */
var RemoteFilesBackendImpl = class {
	registry;
	record;
	view;
	constructor(registry, record, view) {
		this.registry = registry;
		this.record = record;
		this.view = view;
	}
	async readFile(path, offset, maxLines) {
		const absolute = joinRemote(this.record.remotePath, path);
		const hub = this.registry.hub;
		const chunks = [];
		let byteOffset = 0;
		for (;;) {
			const raw = await hub.readFile(this.record.hostId, absolute, {
				offset: byteOffset,
				maxBytes: READ_CHUNK,
				scope: this.record.remotePath
			});
			const chunk = Buffer.from(raw.content ?? "", "base64");
			chunks.push(chunk);
			byteOffset += chunk.byteLength;
			if (byteOffset > READ_MAX_BYTES) throw new Error(`remote file exceeds the ${String(READ_MAX_BYTES)}-byte MCP read limit: ${path}`);
			if (raw.truncated !== true) break;
			if (chunk.byteLength === 0) throw new Error(`remote file read made no progress: ${path}`);
		}
		const bytes = Buffer.concat(chunks);
		if (bytes.includes(0)) throw new Error(`${path} looks binary; only text files can be read`);
		let text;
		try {
			text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
		} catch {
			throw new Error(`${path} is not valid UTF-8 text`);
		}
		const lines = text.split("\n");
		const selected = lines.slice(offset, offset + maxLines);
		return {
			path,
			fromLine: offset + 1,
			toLine: offset + selected.length,
			content: selected.join("\n"),
			hasMore: offset + selected.length < lines.length,
			size: bytes.byteLength
		};
	}
	async listFiles(path, depth, limit) {
		const absolute = joinRemote(this.record.remotePath, path);
		const hub = this.registry.hub;
		const hostView = hub.getHost(this.record.hostId);
		if (hostView?.state !== "online") throw new Error(`host ${this.record.hostId} is ${hostView?.state ?? "offline"}; reconnect the daemon to list files`);
		const command = `node -e ${shellQuote(LIST_FILES_SCRIPT)} -- ${shellQuote(absolute)} ${String(depth)} ${String(limit)}`;
		const result = await hub.exec(this.record.hostId, command, {
			cwd: absolute,
			scope: this.record.remotePath
		});
		if (result.exitCode !== 0) throw new Error(result.stderr?.trim() || `could not list remote directory ${path}`);
		let listed;
		try {
			listed = JSON.parse(result.stdout ?? "[]");
		} catch {
			throw new Error(`remote host returned an invalid directory listing for ${path}`);
		}
		const truncated = listed.length > limit;
		const projectPrefix = absolute === this.record.remotePath ? "" : absolute.slice(this.record.remotePath.length).replace(/^\/+/u, "");
		return {
			entries: listed.slice(0, limit).map((entry) => ({
				path: projectPrefix === "" ? entry.path : posix.join(projectPrefix, entry.path),
				type: entry.type,
				...Number.isFinite(entry.size) && Number(entry.size) >= 0 ? { size: Number(entry.size) } : {}
			})),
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
		return (await Promise.all(this.registry.list().map(async (record) => await this.registry.remoteView(record.id)))).filter((view) => view !== void 0);
	}
	async getBackend(projectId) {
		const record = this.registry.get(projectId);
		if (record === void 0) return void 0;
		const view = await this.registry.remoteView(projectId);
		return view === void 0 ? void 0 : new RemoteFilesBackendImpl(this.registry, record, view);
	}
	async renameProject(projectId, title) {
		await this.registry.rename(projectId, title);
		const view = await this.registry.remoteView(projectId);
		if (view === void 0) throw new Error(`unknown remote project ${projectId}`);
		return view;
	}
	async deleteProject(projectId) {
		return await this.registry.delete(projectId);
	}
};
// src/tools.ts
/** MCP platform tools contributed by the remote-hub plugin. */
const CREATE_DIRECTORY_SCRIPT = "require('node:fs').mkdirSync(process.argv[1], { recursive: true, mode: 0o755 })";
function decodeBase64(value) {
	if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(value) || value.length % 4 === 1) throw new Error("content must be valid base64");
	const content = Buffer.from(value, "base64");
	if (content.toString("base64").replace(/=+$/u, "") !== value.replace(/=+$/u, "")) throw new Error("content must be valid base64");
	return content;
}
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
				const content = decodeBase64(String(args.content));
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
			guard(hub, config, hostId, remotePath);
			if (args.createDirectory === true) {
				const created = await hub.exec(hostId, `node -e ${shellQuote(CREATE_DIRECTORY_SCRIPT)} -- ${shellQuote(remotePath)}`, {});
				if (created.exitCode !== 0) throw new Error(created.stderr?.trim() || `could not create remote directory ${remotePath}`);
			}
			const record = await remoteProjects.createConnected(hostId, remotePath, title);
			return {
				projectId: record.id,
				title: record.title,
				hostId,
				remotePath: record.remotePath,
				workspaceId: record.workspaceId,
				kind: "remote"
			};
		}
	}, {
		name: "list_remote_projects",
		description: "List registered remote projects with host, path and connection state.",
		inputSchema: z$1.object({}),
		handler: async () => ({ projects: await remoteProjects.browserViews() })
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
const inject = [
	"agents",
	"agentPresets",
	"webServer",
	"workspaceRegistry",
	"mcpWorkspaceExtensions",
	"typert",
	"workspaceFiles",
	"terminalController",
	"workingDirectory"
];
function resolveConfig(config) {
	const resolved = config;
	if (!resolved.routePath.startsWith("/") || resolved.routePath.endsWith("/")) throw new Error("remote-hub routePath must be an absolute path without a trailing slash");
	if (resolved.publicWsUrl !== void 0) {
		let url;
		try {
			url = new URL(resolved.publicWsUrl);
		} catch {
			throw new Error("remote-hub publicWsUrl must be a valid ws:// or wss:// URL");
		}
		if (url.protocol !== "ws:" && url.protocol !== "wss:" || url.username !== "" || url.password !== "") throw new Error("remote-hub publicWsUrl must be a valid ws:// or wss:// URL without credentials");
	}
	const distributionUrl = new URL(resolved.distributionPath, "http://localhost");
	if (!resolved.distributionPath.startsWith("/") || resolved.distributionPath.endsWith("/") || distributionUrl.pathname !== resolved.distributionPath || distributionUrl.search !== "" || distributionUrl.hash !== "" || /[\\\s]/u.test(resolved.distributionPath)) throw new Error("remote-hub distributionPath must be an absolute URL path without a trailing slash");
	if (resolved.distributionDir !== void 0 && !resolved.publicWsUrl?.startsWith("wss://")) throw new Error("remote-hub distribution requires a publicWsUrl using wss://");
	if (resolved.leaseSeconds <= resolved.heartbeatIntervalSeconds) throw new Error("remote-hub leaseSeconds must exceed heartbeatIntervalSeconds");
	return resolved;
}
function apply(ctx, config) {
	const resolved = resolveConfig(config);
	const rawLogger = ctx.logger("remote-hub");
	const logger = {
		info: (message) => {
			rawLogger.info(message);
		},
		warn: (message) => {
			rawLogger.warn(message);
		}
	};
	const hub = new RemoteHub(new RemoteHubStore(resolved.storePath ?? defaultHubStorePath()), resolved, logger);
	ctx.effect(() => ctx.provide("remoteHub", hub), "remote-hub: service");
	ctx.effect(() => () => {
		hub.close();
	}, "remote-hub: lifecycle");
	const registry = new RemoteProjectRegistry(hub, resolved, ctx.workspaceRegistry, resolved.remoteProjectStorePath ?? defaultRemoteProjectStorePath(), (message) => rawLogger.info(message));
	ctx.effect(() => mountRemoteProjectLifecycle(ctx, registry), "remote-hub: native Workspace removal");
	ctx.effect(() => ctx.provide("mcpRemoteProjects", registry.service()), "remote-hub: remote projects service");
	ctx.effect(() => mountRemoteWorkspaceGuards(ctx, registry, logger), "remote-hub: remote workspace Files and Terminal guards");
	ctx.effect(() => mountRemoteAgentTools(ctx, registry, logger), "remote-hub: native remote workspace tools");
	ctx.effect(() => registerRemoteHostsRoute(ctx.webServer, hub), "remote-hub: host list route");
	ctx.effect(() => registerRemoteProjectsRoutes(ctx.webServer, registry, resolved.remoteRoots), "remote-hub: browser project routes");
	const distributionDir = resolved.distributionDir;
	const publicWsUrl = resolved.publicWsUrl;
	if (distributionDir !== void 0 && publicWsUrl !== void 0) ctx.effect(() => registerDistributionRoutes(ctx.webServer, distributionDir, resolved.distributionPath, publicWsUrl), "remote-hub: daemon distribution routes");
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

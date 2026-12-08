window.__ModuleLoader__.load({
	id: "dsh-remote-hub",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/client/locales.ts
		/** Copy for the remote-host list appended to Remote connection settings. */
		const en = {
			"time.locale": "en",
			title: "Remote hosts",
			description: "Enrolled machines connect outbound through the DSH remote daemon. Their files, commands, and terminals stay on the remote machine.",
			refresh: "Refresh",
			refreshing: "Refreshing",
			summary: "{online} online · {offline} offline · {revoked} revoked",
			online: "Online",
			offline: "Offline",
			revoked: "Revoked",
			hostname: "Hostname",
			platform: "Platform",
			address: "Address",
			heartbeat: "Last heartbeat",
			generation: "Connection generation",
			deviceId: "Device ID",
			capabilities: "Capabilities",
			never: "Never",
			none: "None",
			empty: "No remote hosts are enrolled yet.",
			loadFailed: "Could not load remote hosts. Check the connection and try again.",
			staleFailed: "The last refresh failed. Showing the most recently loaded hosts.",
			dashboardTitle: "Remote environments",
			dashboardSummary: "{online} online · {total} enrolled",
			dashboardEmpty: "No remote environments are enrolled.",
			loading: "Loading remote environments…",
			moreHosts: "+{count} more in Settings",
			newProject: "New project",
			newProjectDescription: "Choose where the project files and operations live.",
			projectLocation: "Project location",
			local: "Local",
			remote: "Remote",
			localDescription: "Use a directory on this DSH host and open it as a standard workspace.",
			chooseLocal: "Choose local workspace",
			remoteHost: "Remote host",
			remoteDirectory: "Remote directory",
			remoteRoots: "Allowed roots: {roots}",
			remoteRootsUnavailable: "Remote project roots are not configured.",
			projectName: "Project name",
			projectNameOptional: "Optional; defaults to the directory name",
			noOnlineHosts: "Connect an enrolled remote host before creating a remote project.",
			projectsLoadFailed: "Could not load remote project settings. Try again.",
			hostRequired: "Choose an online remote host.",
			absolutePathRequired: "Enter an absolute remote directory path.",
			projectCreateFailed: "Could not create the remote project. Check that the host is online and the directory exists under an allowed root.",
			projectCreated: "Remote project created.",
			remoteProjectCount: "{count} remote projects registered",
			createProject: "Create project",
			creating: "Creating…",
			close: "Close",
			cancel: "Cancel"
		};
		/** Simplified Chinese dictionary. */
		const zh = {
			"time.locale": "zh-CN",
			title: "远程主机",
			description: "已登记的主机通过 DSH remote daemon 主动向外连接；文件、命令和终端仍在远程主机上运行。",
			refresh: "刷新",
			refreshing: "刷新中",
			summary: "{online} 台在线 · {offline} 台离线 · {revoked} 台已撤销",
			online: "在线",
			offline: "离线",
			revoked: "已撤销",
			hostname: "主机名",
			platform: "平台",
			address: "地址",
			heartbeat: "最近心跳",
			generation: "连接代次",
			deviceId: "设备 ID",
			capabilities: "能力",
			never: "暂无",
			none: "无",
			empty: "尚未登记远程主机",
			loadFailed: "无法加载远程主机，请检查连接后重试",
			staleFailed: "最近一次刷新失败，当前显示上次成功加载的主机",
			dashboardTitle: "远程环境",
			dashboardSummary: "{online} 台在线 · {total} 台已登记",
			dashboardEmpty: "尚未登记远程环境",
			loading: "正在加载远程环境…",
			moreHosts: "设置中还有 {count} 台",
			newProject: "新建项目",
			newProjectDescription: "选择项目文件和操作所在的位置",
			projectLocation: "项目位置",
			local: "本地",
			remote: "远程",
			localDescription: "选择当前 DSH 主机上的目录，并作为标准工作区打开",
			chooseLocal: "选择本地工作区",
			remoteHost: "远程主机",
			remoteDirectory: "远程目录",
			remoteRoots: "允许的根目录：{roots}",
			remoteRootsUnavailable: "尚未配置远程项目根目录",
			projectName: "项目名称",
			projectNameOptional: "可选；默认使用目录名称",
			noOnlineHosts: "请先连接一台已登记的远程主机，再创建远程项目",
			projectsLoadFailed: "无法加载远程项目设置，请重试",
			hostRequired: "请选择一台在线远程主机",
			absolutePathRequired: "请输入远程目录的绝对路径",
			projectCreateFailed: "无法创建远程项目，请确认主机在线且目录存在于允许的根目录中",
			projectCreated: "远程项目已创建",
			remoteProjectCount: "已登记 {count} 个远程项目",
			createProject: "创建项目",
			creating: "正在创建…",
			close: "关闭",
			cancel: "取消"
		};
		// src/hostsApi.ts
		/** Same-origin endpoint that lists enrolled remote hosts. */
		const REMOTE_HOSTS_API_PATH = "/plugins/dsh-remote-hub/hosts";
		// src/client/remoteHostsController.ts
		/** Browser-side polling owner for the authenticated remote-host list. */
		const ABSENT_POLL_INTERVAL_MS = 15e3;
		const ABSENT_REQUEST_TIMEOUT_MS = 1e4;
		/** Resolve one plugin route under the page's reverse-proxy directory. */
		function pluginApiUrl(path, base = document.querySelector("base[href]")?.href ?? document.baseURI) {
			const directory = new URL(base);
			directory.search = "";
			directory.hash = "";
			if (!directory.pathname.endsWith("/")) directory.pathname += "/";
			return new URL(path.replace(/^\//u, ""), directory).toString();
		}
		/** Resolve the inventory route under the page's reverse-proxy directory. */
		function remoteHostsUrl(base = document.querySelector("base[href]")?.href ?? document.baseURI) {
			return pluginApiUrl(REMOTE_HOSTS_API_PATH, base);
		}
		function isRecord$1(value) {
			return value !== null && typeof value === "object" && !Array.isArray(value);
		}
		function requiredString$1(row, key) {
			const value = row[key];
			if (typeof value !== "string") throw new Error(`remote host field ${key} must be a string`);
			return value;
		}
		function optionalString(row, key) {
			const value = row[key];
			if (value === void 0) return void 0;
			if (typeof value !== "string") throw new Error(`remote host field ${key} must be a string`);
			return value;
		}
		function parseHost(value) {
			if (!isRecord$1(value)) throw new Error("remote host entry must be an object");
			const state = value.state;
			if (state !== "online" && state !== "offline" && state !== "revoked") throw new Error("remote host state is invalid");
			const generation = value.generation;
			if (!Number.isSafeInteger(generation) || typeof generation !== "number" || generation < 0) throw new Error("remote host generation is invalid");
			const capabilities = value.capabilities;
			if (!Array.isArray(capabilities) || !capabilities.every((item) => typeof item === "string")) throw new Error("remote host capabilities are invalid");
			return {
				id: requiredString$1(value, "id"),
				label: requiredString$1(value, "label"),
				state,
				generation,
				lastHeartbeatAt: optionalString(value, "lastHeartbeatAt"),
				remoteAddress: optionalString(value, "remoteAddress"),
				os: requiredString$1(value, "os"),
				arch: requiredString$1(value, "arch"),
				hostname: requiredString$1(value, "hostname"),
				capabilities: [...capabilities]
			};
		}
		/**
		* Parse the untrusted browser response before publishing it to React.
		* @param value - Decoded JSON response.
		* @returns Validated remote hosts.
		*/
		function parseRemoteHostsResponse(value) {
			if (!isRecord$1(value) || !Array.isArray(value.hosts)) throw new Error("remote hosts response is invalid");
			return value.hosts.map(parseHost);
		}
		const DEFAULT_OPTIONS = {
			pollIntervalMs: () => ABSENT_POLL_INTERVAL_MS,
			requestTimeoutMs: () => ABSENT_REQUEST_TIMEOUT_MS,
			reportListenerError: (error) => {
				console.error("remote-hub inventory listener failed", error);
			}
		};
		/** Own polling, request cancellation, and stable browser snapshots. */
		var RemoteHostsController = class {
			fetchHosts;
			resolveUrl;
			options;
			snapshot = {
				status: "idle",
				hosts: [],
				refreshing: false
			};
			listeners = /* @__PURE__ */ new Set();
			timer;
			abort;
			request;
			disposed = false;
			source = {
				getSnapshot: () => this.snapshot,
				subscribe: (listener) => {
					if (this.disposed) return () => void 0;
					this.listeners.add(listener);
					if (this.listeners.size === 1) this.startPolling();
					let active = true;
					return () => {
						if (!active) return;
						active = false;
						this.listeners.delete(listener);
						if (this.listeners.size === 0) this.stopPolling();
					};
				}
			};
			constructor(fetchHosts = globalThis.fetch.bind(globalThis), resolveUrl = remoteHostsUrl, options = DEFAULT_OPTIONS) {
				this.fetchHosts = fetchHosts;
				this.resolveUrl = resolveUrl;
				this.options = options;
			}
			/** Start one refresh; concurrent callers share the active request. */
			refresh = () => {
				if (this.disposed) return Promise.resolve();
				if (this.request !== void 0) return this.request;
				const request = this.load().finally(() => {
					if (this.request === request) this.request = void 0;
				});
				this.request = request;
				return request;
			};
			/** Stop timers, requests, and publications. */
			dispose() {
				if (this.disposed) return;
				this.disposed = true;
				this.stopPolling();
				this.listeners.clear();
			}
			startPolling() {
				this.schedulePoll();
				this.refresh();
			}
			schedulePoll() {
				if (this.disposed || this.listeners.size === 0 || this.timer !== void 0) return;
				this.timer = setTimeout(() => {
					this.timer = void 0;
					if (this.disposed || this.listeners.size === 0) return;
					this.refresh();
					this.schedulePoll();
				}, this.options.pollIntervalMs());
			}
			stopPolling() {
				if (this.timer !== void 0) clearTimeout(this.timer);
				this.timer = void 0;
				this.request = void 0;
				this.abort?.abort();
			}
			async load() {
				this.abort?.abort();
				const abort = new AbortController();
				let timedOut = false;
				const deadline = setTimeout(() => {
					timedOut = true;
					abort.abort();
				}, this.options.requestTimeoutMs());
				this.abort = abort;
				try {
					this.publish({
						...this.snapshot,
						status: this.snapshot.hosts.length === 0 ? "loading" : this.snapshot.status,
						refreshing: true,
						error: void 0
					});
					if (this.disposed || abort.signal.aborted) return;
					const response = await this.fetchHosts(this.resolveUrl(), {
						credentials: "same-origin",
						headers: { accept: "application/json" },
						signal: abort.signal
					});
					if (!response.ok) throw new Error(`remote hosts request failed with HTTP ${response.status}`);
					const hosts = parseRemoteHostsResponse(await response.json());
					if (abort.signal.aborted || this.disposed) return;
					this.publish({
						status: "ready",
						hosts,
						refreshing: false
					});
				} catch (error) {
					if (this.disposed || abort.signal.aborted && !timedOut) return;
					this.publish({
						...this.snapshot,
						status: this.snapshot.hosts.length === 0 ? "error" : "ready",
						refreshing: false,
						error: timedOut ? "remote hosts request timed out" : error instanceof Error ? error.message : String(error)
					});
				} finally {
					clearTimeout(deadline);
					if (this.abort === abort) this.abort = void 0;
				}
			}
			publish(snapshot) {
				if (this.disposed) return;
				this.snapshot = snapshot;
				for (const listener of [...this.listeners]) try {
					listener();
				} catch (error) {
					this.options.reportListenerError(error);
				}
			}
		};
		// src/projectsApi.ts
		/** Authenticated browser API for remote-project creation. */
		/** Same-origin endpoint that lists remote projects and allowed remote roots. */
		const REMOTE_PROJECTS_API_PATH = "/plugins/dsh-remote-hub/projects";
		/** Same-origin endpoint that creates one remote project. */
		const REMOTE_PROJECTS_CREATE_API_PATH = "/plugins/dsh-remote-hub/projects/create";
		// src/client/remoteProjectsClient.ts
		/** Browser client for owner-authenticated remote-project routes. */
		function isRecord(value) {
			return value !== null && typeof value === "object" && !Array.isArray(value);
		}
		function requiredString(row, key) {
			const value = row[key];
			if (typeof value !== "string") throw new Error(`remote project field ${key} must be a string`);
			return value;
		}
		function parseProject(value) {
			if (!isRecord(value)) throw new Error("remote project entry must be an object");
			const connectionState = value.connectionState;
			if (connectionState !== "online" && connectionState !== "offline" && connectionState !== "revoked") throw new Error("remote project connection state is invalid");
			return {
				id: requiredString(value, "id"),
				title: requiredString(value, "title"),
				hostId: requiredString(value, "hostId"),
				remotePath: requiredString(value, "remotePath"),
				createdAt: requiredString(value, "createdAt"),
				connectionState
			};
		}
		/** Validate a remote-project listing response. */
		function parseRemoteProjectsResponse(value) {
			if (!isRecord(value) || !Array.isArray(value.projects) || !Array.isArray(value.remoteRoots) || !value.remoteRoots.every((root) => typeof root === "string")) throw new Error("remote projects response is invalid");
			return {
				projects: value.projects.map(parseProject),
				remoteRoots: [...value.remoteRoots]
			};
		}
		/** Load remote projects and the configured roots available to the owner. */
		async function listRemoteProjects(signal) {
			const response = await fetch(pluginApiUrl(REMOTE_PROJECTS_API_PATH), {
				credentials: "same-origin",
				headers: { accept: "application/json" },
				signal
			});
			if (!response.ok) throw new Error(await responseError(response, "Could not load remote projects"));
			return parseRemoteProjectsResponse(await response.json());
		}
		/** Validate and persist one remote project through the Host plugin. */
		async function createRemoteProject(input, signal) {
			const response = await fetch(pluginApiUrl(REMOTE_PROJECTS_CREATE_API_PATH), {
				method: "POST",
				credentials: "same-origin",
				headers: {
					accept: "application/json",
					"content-type": "application/json"
				},
				body: JSON.stringify(input),
				signal
			});
			if (!response.ok) throw new Error(await responseError(response, "Could not create the remote project"));
			const value = await response.json();
			if (!isRecord(value)) throw new Error("remote project creation response is invalid");
			return parseProject(value.project);
		}
		async function responseError(response, fallback) {
			try {
				const value = await response.json();
				return isRecord(value) && typeof value.error === "string" ? value.error : fallback;
			} catch {
				return fallback;
			}
		}
		// \0dsh-remote-hub-css:/var/tmp/dsh-remote-hub/src/client/RemoteHostsHome.module.css.mjs
		const css$1 = ".spGEaG_dashboard{z-index:2;box-sizing:border-box;border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);width:min(360px,100% - 44px);max-height:min(260px,100% - 40px);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-panel);flex-direction:column;gap:10px;padding:14px;display:flex;position:absolute;top:20px;right:22px;overflow:auto}.spGEaG_dashboardHeader{justify-content:space-between;align-items:flex-start;gap:12px;min-width:0;display:flex}.spGEaG_dashboardHeader>div{min-width:0}.spGEaG_dashboard h2,.spGEaG_dashboard p{margin:0}.spGEaG_dashboard h2{font-size:14px;font-weight:500;line-height:22px}.spGEaG_dashboardHeader p,.spGEaG_dashboardState,.spGEaG_moreHosts,.spGEaG_projectCount{color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;font-size:12px;line-height:18px}.spGEaG_hostList{flex-direction:column;gap:2px;margin:0;padding:0;list-style:none;display:flex}.spGEaG_hostList li{border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);grid-template-columns:auto minmax(72px,auto) minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0;padding:6px 8px;font-size:12px;line-height:18px;display:grid}.spGEaG_hostName{text-overflow:ellipsis;white-space:nowrap;min-width:0;font-weight:500;overflow:hidden}.spGEaG_hostPlatform{min-width:0;color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.spGEaG_hostStatus{color:var(--dsw-alias-label-secondary)}.spGEaG_modal{width:min(480px,100vw - 24px)}.spGEaG_modePanel{flex-direction:column;gap:14px;min-width:0;padding-top:16px;display:flex}.spGEaG_modePanel>p{color:var(--dsw-alias-label-secondary);margin:0;font-size:13px;line-height:20px}.spGEaG_field{min-width:0;color:var(--dsw-alias-label-secondary);flex-direction:column;gap:6px;font-size:13px;line-height:20px;display:flex}.spGEaG_field select{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-base);width:100%;min-height:36px;color:var(--dsw-alias-label-primary);font:inherit;outline:none;padding:7px 10px}.spGEaG_field select:focus-visible{border-color:var(--dsw-alias-brand-primary)}.spGEaG_field small{color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;font-size:12px;line-height:18px}.spGEaG_notice,.spGEaG_error,.spGEaG_success{border-radius:var(--dsw-radius-lg);padding:9px 11px;font-size:13px;line-height:20px}.spGEaG_notice{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary)}.spGEaG_error{border:.5px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-error)}.spGEaG_success{border:.5px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}@media (width<=700px){.spGEaG_dashboard{width:calc(100% - 24px);max-height:190px;padding:12px;top:8px;right:12px}.spGEaG_hostList li{grid-template-columns:auto minmax(0,1fr) auto}.spGEaG_hostPlatform{display:none}}@media (pointer:coarse){.spGEaG_field select,.spGEaG_field input{font-size:16px}}";
		const tagId$1 = "dsh-remote-hub/RemoteHostsHome.module.css";
		if (typeof document !== "undefined") {
			let tag = document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]");
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-remote-hub";
				tag.dataset.pluginCss = tagId$1;
				document.head.appendChild(tag);
			}
			tag.textContent = css$1;
		}
		var RemoteHostsHome_module_css_default = {
			"dashboard": "spGEaG_dashboard",
			"dashboardHeader": "spGEaG_dashboardHeader",
			"dashboardState": "spGEaG_dashboardState",
			"error": "spGEaG_error",
			"field": "spGEaG_field",
			"hostList": "spGEaG_hostList",
			"hostName": "spGEaG_hostName",
			"hostPlatform": "spGEaG_hostPlatform",
			"hostStatus": "spGEaG_hostStatus",
			"modal": "spGEaG_modal",
			"modePanel": "spGEaG_modePanel",
			"moreHosts": "spGEaG_moreHosts",
			"notice": "spGEaG_notice",
			"projectCount": "spGEaG_projectCount",
			"success": "spGEaG_success"
		};
		// src/client/RemoteHostsHome.tsx
		/** Remote environment summary and project creation on the blank Conversation home. */
		const STATE_DOTS$1 = {
			online: "done",
			offline: "idle",
			revoked: "error"
		};
		const PROJECT_REQUEST_TIMEOUT_MS = 3e4;
		/** Preserve the Conversation body and add a remote-environment panel on its blank home. */
		function RemoteHostsHome({ hero, children, t, useRemoteHosts, listRemoteProjects, createRemoteProject, openLocalWorkspace, renderFactorySlot }) {
			const snapshot = useRemoteHosts((state) => state);
			const [modalOpen, setModalOpen] = (0, react.useState)(false);
			const [mode, setMode] = (0, react.useState)("remote");
			const [projects, setProjects] = (0, react.useState)({
				projects: [],
				remoteRoots: []
			});
			const [loadingProjects, setLoadingProjects] = (0, react.useState)(false);
			const [submitting, setSubmitting] = (0, react.useState)(false);
			const [formError, setFormError] = (0, react.useState)();
			const [created, setCreated] = (0, react.useState)();
			const [hostId, setHostId] = (0, react.useState)("");
			const [remotePath, setRemotePath] = (0, react.useState)("");
			const [title, setTitle] = (0, react.useState)("");
			const [localPickerOpen, setLocalPickerOpen] = (0, react.useState)(false);
			const localAnchor = (0, react.useRef)(null);
			const listRequest = (0, react.useRef)(void 0);
			const createRequest = (0, react.useRef)(void 0);
			const tabsId = (0, react.useId)();
			const online = snapshot.hosts.filter((host) => host.state === "online");
			const displayed = [...snapshot.hosts].sort((left, right) => Number(right.state === "online") - Number(left.state === "online")).slice(0, 3);
			const onlineIds = online.map((host) => host.id).join("\0");
			(0, react.useEffect)(() => {
				setHostId((current) => online.some((host) => host.id === current) ? current : online[0]?.id ?? "");
			}, [onlineIds]);
			(0, react.useEffect)(() => () => {
				listRequest.current?.abort();
				createRequest.current?.abort();
			}, []);
			const openCreate = () => {
				listRequest.current?.abort();
				const request = new AbortController();
				listRequest.current = request;
				setModalOpen(true);
				setMode("remote");
				setFormError(void 0);
				setCreated(void 0);
				setLoadingProjects(true);
				listRemoteProjects(request.signal).then((next) => {
					if (request.signal.aborted) return;
					setProjects(next);
					setRemotePath((current) => current || next.remoteRoots[0] || "");
				}).catch(() => {
					if (!request.signal.aborted) setFormError(t("projectsLoadFailed"));
				}).finally(() => {
					if (listRequest.current === request) {
						listRequest.current = void 0;
						setLoadingProjects(false);
					}
				});
			};
			const closeModal = () => {
				listRequest.current?.abort();
				createRequest.current?.abort();
				listRequest.current = void 0;
				createRequest.current = void 0;
				setLoadingProjects(false);
				setSubmitting(false);
				setModalOpen(false);
				setLocalPickerOpen(false);
			};
			const submitRemote = () => {
				const path = remotePath.trim();
				if (!online.some((host) => host.id === hostId)) {
					setFormError(t("hostRequired"));
					return;
				}
				if (!path.startsWith("/")) {
					setFormError(t("absolutePathRequired"));
					return;
				}
				if (projects.remoteRoots.length === 0) {
					setFormError(t("remoteRootsUnavailable"));
					return;
				}
				createRequest.current?.abort();
				const request = new AbortController();
				createRequest.current = request;
				let timedOut = false;
				const timeout = setTimeout(() => {
					timedOut = true;
					request.abort();
				}, PROJECT_REQUEST_TIMEOUT_MS);
				setSubmitting(true);
				setFormError(void 0);
				setCreated(void 0);
				createRemoteProject({
					hostId,
					remotePath: path,
					...title.trim() === "" ? {} : { title: title.trim() }
				}, request.signal).then((project) => {
					if (request.signal.aborted) return;
					setProjects((current) => ({
						...current,
						projects: current.projects.some((item) => item.id === project.id) ? current.projects : [...current.projects, project]
					}));
					setCreated(t("projectCreated"));
				}).catch(() => {
					if (!request.signal.aborted || timedOut) setFormError(t("projectCreateFailed"));
				}).finally(() => {
					clearTimeout(timeout);
					if (createRequest.current === request) {
						createRequest.current = void 0;
						setSubmitting(false);
					}
				});
			};
			const locationOptions = [{
				value: "local",
				label: t("local")
			}, {
				value: "remote",
				label: t("remote")
			}];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				children,
				hero && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("aside", {
					className: RemoteHostsHome_module_css_default.dashboard,
					"aria-label": t("dashboardTitle"),
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsHome_module_css_default.dashboardHeader,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", { children: t("dashboardTitle") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("dashboardSummary", {
								online: online.length,
								total: snapshot.hosts.length
							}) })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								size: "sm",
								onClick: openCreate,
								children: t("newProject")
							})]
						}),
						snapshot.status === "loading" || snapshot.status === "idle" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: RemoteHostsHome_module_css_default.dashboardState,
							children: t("loading")
						}) : snapshot.status === "error" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: RemoteHostsHome_module_css_default.dashboardState,
							role: "alert",
							children: t("loadFailed")
						}) : displayed.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: RemoteHostsHome_module_css_default.dashboardState,
							children: t("dashboardEmpty")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
							className: RemoteHostsHome_module_css_default.hostList,
							children: displayed.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
									state: STATE_DOTS$1[host.state],
									size: 8
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: RemoteHostsHome_module_css_default.hostName,
									children: host.label
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: RemoteHostsHome_module_css_default.hostPlatform,
									children: [
										host.hostname,
										" · ",
										host.os,
										"/",
										host.arch
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: RemoteHostsHome_module_css_default.hostStatus,
									children: t(host.state)
								})
							] }, host.id))
						}),
						snapshot.hosts.length > displayed.length && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: RemoteHostsHome_module_css_default.moreHosts,
							children: t("moreHosts", { count: snapshot.hosts.length - displayed.length })
						})
					]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: modalOpen,
					onClose: closeModal,
					title: t("newProject"),
					description: t("newProjectDescription"),
					closeLabel: t("close"),
					className: RemoteHostsHome_module_css_default.modal,
					footer: mode === "remote" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "ghost",
						onClick: closeModal,
						children: t("cancel")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						disabled: submitting || loadingProjects || online.length === 0 || projects.remoteRoots.length === 0,
						onClick: submitRemote,
						children: t(submitting ? "creating" : "createProject")
					})] }) : void 0,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.SegmentedControl, {
						id: tabsId,
						value: mode,
						options: locationOptions,
						onChange: (next) => {
							setMode(next);
							setFormError(void 0);
							setCreated(void 0);
						},
						label: t("projectLocation"),
						disabled: submitting
					}), mode === "local" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						id: `${tabsId}-local-panel`,
						role: "tabpanel",
						"aria-labelledby": `${tabsId}-local`,
						className: RemoteHostsHome_module_css_default.modePanel,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("localDescription") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								ref: localAnchor,
								variant: "outline",
								onClick: () => {
									setLocalPickerOpen((value) => !value);
								},
								children: t("chooseLocal")
							}),
							renderFactorySlot("workspace.picker", {
								open: localPickerOpen,
								anchorRef: localAnchor,
								onPick: (workspaceId) => {
									setLocalPickerOpen(false);
									setModalOpen(false);
									openLocalWorkspace(workspaceId);
								},
								onClose: () => {
									setLocalPickerOpen(false);
								}
							})
						]
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						id: `${tabsId}-remote-panel`,
						role: "tabpanel",
						"aria-labelledby": `${tabsId}-remote`,
						className: RemoteHostsHome_module_css_default.modePanel,
						"aria-busy": loadingProjects || submitting || void 0,
						children: [
							online.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: RemoteHostsHome_module_css_default.notice,
								role: "status",
								children: t("noOnlineHosts")
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: RemoteHostsHome_module_css_default.field,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remoteHost") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
										value: hostId,
										disabled: submitting,
										onChange: (event) => {
											setHostId(event.target.value);
										},
										children: online.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("option", {
											value: host.id,
											children: [
												host.label,
												" · ",
												host.hostname
											]
										}, host.id))
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: RemoteHostsHome_module_css_default.field,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remoteDirectory") }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
											value: remotePath,
											disabled: submitting,
											list: `${tabsId}-roots`,
											placeholder: projects.remoteRoots[0] ?? "/workspace/project",
											onChange: (event) => {
												setRemotePath(event.target.value);
											}
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("datalist", {
											id: `${tabsId}-roots`,
											children: projects.remoteRoots.map((root) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", { value: root }, root))
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: projects.remoteRoots.length === 0 ? t("remoteRootsUnavailable") : t("remoteRoots", { roots: projects.remoteRoots.join(", ") }) })
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: RemoteHostsHome_module_css_default.field,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("projectName") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
										value: title,
										disabled: submitting,
										placeholder: t("projectNameOptional"),
										onChange: (event) => {
											setTitle(event.target.value);
										}
									})]
								})
							] }),
							formError !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: RemoteHostsHome_module_css_default.error,
								role: "alert",
								children: formError
							}),
							created !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: RemoteHostsHome_module_css_default.success,
								role: "status",
								children: created
							}),
							projects.projects.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: RemoteHostsHome_module_css_default.projectCount,
								children: t("remoteProjectCount", { count: projects.projects.length })
							})
						]
					})]
				})
			] });
		}
		// \0dsh-remote-hub-css:/var/tmp/dsh-remote-hub/src/client/RemoteHostsSection.module.css.mjs
		const css = ".rk_XCq_section{min-width:0;color:var(--dsw-alias-label-primary);flex-direction:column;gap:14px;padding:8px 0;display:flex;container-type:inline-size}.rk_XCq_header{justify-content:space-between;align-items:flex-start;gap:16px;min-width:0;display:flex}.rk_XCq_heading{flex-direction:column;flex:1;gap:4px;min-width:0;display:flex}.rk_XCq_title{margin:0;font-size:18px;font-weight:500;line-height:28px}.rk_XCq_description,.rk_XCq_summary{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;margin:0;font-size:13px;line-height:20px}.rk_XCq_summary{color:var(--dsw-alias-label-tertiary)}.rk_XCq_error{border:.5px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-settings-card-fill);min-width:0;color:var(--dsw-alias-label-error);justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;font-size:13px;line-height:20px;display:flex}.rk_XCq_hosts{grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:12px;min-width:0;display:grid}.rk_XCq_card{border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);flex-direction:column;gap:14px;min-width:0;padding:16px;display:flex}.rk_XCq_card[data-state=online]{border-color:var(--dsw-alias-state-success-primary)}.rk_XCq_card[data-state=revoked]{border-color:var(--dsw-alias-state-error-primary)}.rk_XCq_cardHeader,.rk_XCq_identity{align-items:center;min-width:0;display:flex}.rk_XCq_cardHeader{justify-content:space-between;gap:12px}.rk_XCq_identity{flex:1;gap:10px}.rk_XCq_identityText{flex-direction:column;min-width:0;display:flex}.rk_XCq_hostLabel{overflow-wrap:anywhere;margin:0;font-size:14px;font-weight:500;line-height:22px}.rk_XCq_hostState,.rk_XCq_capabilitiesLabel,.rk_XCq_muted{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}.rk_XCq_generation{flex:none}.rk_XCq_details{grid-template-columns:max-content minmax(0,1fr);gap:6px 14px;min-width:0;margin:0;font-size:13px;line-height:20px;display:grid}.rk_XCq_details dt{color:var(--dsw-alias-label-tertiary)}.rk_XCq_details dd{min-width:0;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;margin:0}.rk_XCq_details code{color:inherit;font-family:var(--dsw-font-mono,ui-monospace, SFMono-Regular, Menlo, monospace);word-break:break-all;font-size:12px}.rk_XCq_capabilities{border-top:.5px solid var(--dsw-alias-border-l2);flex-direction:column;gap:6px;min-width:0;padding-top:12px;display:flex}.rk_XCq_tags{flex-wrap:wrap;gap:6px;min-width:0;display:flex}.rk_XCq_tag{white-space:normal;overflow-wrap:anywhere;max-width:100%}.rk_XCq_empty{border:.5px dashed var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);color:var(--dsw-alias-label-tertiary);text-align:center;padding:28px 16px;font-size:13px;line-height:20px}.rk_XCq_skeleton{min-height:174px}.rk_XCq_skeletonTitle,.rk_XCq_skeletonLine,.rk_XCq_skeletonShort{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-skeleton)}.rk_XCq_skeletonTitle{width:42%;height:18px}.rk_XCq_skeletonLine{width:100%;height:12px}.rk_XCq_skeletonShort{width:64%;height:12px}@container (width<=420px){.rk_XCq_header,.rk_XCq_error{flex-direction:column;align-items:stretch}.rk_XCq_header button,.rk_XCq_error button{align-self:flex-start}.rk_XCq_details{grid-template-columns:1fr;gap:1px}.rk_XCq_details dd:not(:last-child){margin-bottom:7px}}";
		const tagId = "dsh-remote-hub/RemoteHostsSection.module.css";
		if (typeof document !== "undefined") {
			let tag = document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]");
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-remote-hub";
				tag.dataset.pluginCss = tagId;
				document.head.appendChild(tag);
			}
			tag.textContent = css;
		}
		var RemoteHostsSection_module_css_default = {
			"capabilities": "rk_XCq_capabilities",
			"capabilitiesLabel": "rk_XCq_capabilitiesLabel",
			"card": "rk_XCq_card",
			"cardHeader": "rk_XCq_cardHeader",
			"description": "rk_XCq_description",
			"details": "rk_XCq_details",
			"empty": "rk_XCq_empty",
			"error": "rk_XCq_error",
			"generation": "rk_XCq_generation",
			"header": "rk_XCq_header",
			"heading": "rk_XCq_heading",
			"hostLabel": "rk_XCq_hostLabel",
			"hosts": "rk_XCq_hosts",
			"hostState": "rk_XCq_hostState",
			"identity": "rk_XCq_identity",
			"identityText": "rk_XCq_identityText",
			"muted": "rk_XCq_muted",
			"section": "rk_XCq_section",
			"skeleton": "rk_XCq_skeleton",
			"skeletonLine": "rk_XCq_skeletonLine",
			"skeletonShort": "rk_XCq_skeletonShort",
			"skeletonTitle": "rk_XCq_skeletonTitle",
			"summary": "rk_XCq_summary",
			"tag": "rk_XCq_tag",
			"tags": "rk_XCq_tags",
			"title": "rk_XCq_title"
		};
		// src/client/RemoteHostsSection.tsx
		/** Enrolled remote-host inventory for Remote connection settings. */
		const STATE_DOTS = {
			online: "done",
			offline: "idle",
			revoked: "error"
		};
		/**
		* Render enrolled machines and their current hub state.
		* @param props - Settings owner values, inventory injection, and localized copy.
		* @returns Remote-host settings section.
		*/
		function RemoteHostsSection({ t, useRemoteHosts, refresh }) {
			const snapshot = useRemoteHosts((state) => state);
			const titleId = (0, react.useId)();
			const counts = snapshot.hosts.reduce((result, host) => {
				result[host.state] += 1;
				return result;
			}, {
				online: 0,
				offline: 0,
				revoked: 0
			});
			const initialLoading = snapshot.status === "idle" || snapshot.status === "loading";
			const timestampFormatter = new Intl.DateTimeFormat(t("time.locale"), {
				dateStyle: "short",
				timeStyle: "medium"
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: RemoteHostsSection_module_css_default.section,
				"aria-labelledby": titleId,
				"aria-busy": snapshot.refreshing || void 0,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
						className: RemoteHostsSection_module_css_default.header,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsSection_module_css_default.heading,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
								id: titleId,
								className: RemoteHostsSection_module_css_default.title,
								children: t("title")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: RemoteHostsSection_module_css_default.description,
								children: t("description")
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "outline",
							size: "sm",
							icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutlineRegular, { size: 16 }),
							disabled: snapshot.refreshing,
							onClick: () => {
								refresh();
							},
							children: t(snapshot.refreshing ? "refreshing" : "refresh")
						})]
					}),
					!initialLoading && snapshot.hosts.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: RemoteHostsSection_module_css_default.summary,
						role: "status",
						children: t("summary", counts)
					}),
					snapshot.error !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: RemoteHostsSection_module_css_default.error,
						role: "alert",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(snapshot.hosts.length === 0 ? "loadFailed" : "staleFailed") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "outline",
							size: "sm",
							disabled: snapshot.refreshing,
							onClick: () => {
								refresh();
							},
							children: t("refresh")
						})]
					}),
					initialLoading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkeletonList, {}) : snapshot.hosts.length === 0 ? snapshot.status === "error" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: RemoteHostsSection_module_css_default.empty,
						children: t("empty")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: RemoteHostsSection_module_css_default.hosts,
						children: snapshot.hosts.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HostCard, {
							host,
							t,
							timestampFormatter
						}, host.id))
					})
				]
			});
		}
		function HostCard({ host, t, timestampFormatter }) {
			const stateLabel = t(host.state);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("article", {
				className: RemoteHostsSection_module_css_default.card,
				"data-state": host.state,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
						className: RemoteHostsSection_module_css_default.cardHeader,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsSection_module_css_default.identity,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
								state: STATE_DOTS[host.state],
								size: 10
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RemoteHostsSection_module_css_default.identityText,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
									className: RemoteHostsSection_module_css_default.hostLabel,
									children: host.label
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: RemoteHostsSection_module_css_default.hostState,
									children: stateLabel
								})]
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: RemoteHostsSection_module_css_default.generation,
							title: t("generation"),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Tag, {
								tone: "neutral",
								children: ["#", host.generation]
							})
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
						className: RemoteHostsSection_module_css_default.details,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
								label: t("hostname"),
								value: host.hostname
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
								label: t("platform"),
								value: `${host.os} · ${host.arch}`
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
								label: t("address"),
								value: host.remoteAddress ?? t("never")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
								label: t("heartbeat"),
								value: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Timestamp, {
									value: host.lastHeartbeatAt,
									empty: t("never"),
									formatter: timestampFormatter
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
								label: t("deviceId"),
								value: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: host.id })
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: RemoteHostsSection_module_css_default.capabilities,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: RemoteHostsSection_module_css_default.capabilitiesLabel,
							children: t("capabilities")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: RemoteHostsSection_module_css_default.tags,
							children: host.capabilities.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: RemoteHostsSection_module_css_default.muted,
								children: t("none")
							}) : host.capabilities.map((capability) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tag, {
								tone: "neutral",
								className: RemoteHostsSection_module_css_default.tag,
								children: capability
							}, capability))
						})]
					})
				]
			});
		}
		function Detail({ label, value }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: value })] });
		}
		function Timestamp({ value, empty, formatter }) {
			if (value === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: empty });
			const date = new Date(value);
			if (Number.isNaN(date.getTime())) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: empty });
			const formatted = formatter.format(date);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("time", {
				dateTime: value,
				title: formatted,
				children: formatted
			});
		}
		function SkeletonList() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: RemoteHostsSection_module_css_default.hosts,
				role: "status",
				"aria-live": "polite",
				children: [0, 1].map((index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: `${RemoteHostsSection_module_css_default.card} ${RemoteHostsSection_module_css_default.skeleton}`,
					"aria-hidden": "true",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: RemoteHostsSection_module_css_default.skeletonTitle }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: RemoteHostsSection_module_css_default.skeletonLine }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: RemoteHostsSection_module_css_default.skeletonLine }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: RemoteHostsSection_module_css_default.skeletonShort })
					]
				}, index))
			});
		}
		// src/client/index.tsx
		/** Browser services consumed by the settings and home extensions. */
		const inject = [
			"slots",
			"locale",
			"uiWorkspace"
		];
		const MAX_TIMER_MS = 2147483647;
		function timerMilliseconds(seconds, fallback) {
			return Math.min((seconds ?? fallback) * 1e3, MAX_TIMER_MS);
		}
		/**
		* Register localized remote hosts below the built-in Remote connection content.
		* @param ctx - Browser context providing settings slots and locale dictionaries.
		*/
		function apply(ctx, config) {
			ctx.effect(() => ctx.locale.register("remoteHosts", {
				en,
				zh
			}), "remote-hub: browser dictionaries");
			const controller = new RemoteHostsController(void 0, void 0, {
				pollIntervalMs: () => timerMilliseconds(config.browserPollSeconds.get(), 15),
				requestTimeoutMs: () => timerMilliseconds(config.browserRequestTimeoutSeconds.get(), 10),
				reportListenerError: (error) => {
					console.error("remote-hub inventory listener failed", error);
				}
			});
			ctx.effect(() => () => {
				controller.dispose();
			}, "remote-hub: browser inventory");
			const face = {
				hooks: { remoteHosts: controller.source },
				refresh: controller.refresh
			};
			ctx.slots.inject("settings.remoteConnection.extensions", () => ctx.slots.register({
				name: "settings.remoteConnection.extensions",
				id: "dsh-remote-hub-hosts",
				order: 100,
				locale: "remoteHosts",
				inject: () => face
			}, RemoteHostsSection));
			ctx.slots.inject("conversation.hero.frame", () => ctx.slots.register({
				name: "conversation.hero.frame",
				id: "dsh-remote-hub-home",
				order: 100,
				locale: "remoteHosts",
				inject: () => ({
					hooks: { remoteHosts: controller.source },
					listRemoteProjects,
					createRemoteProject,
					openLocalWorkspace: async (workspaceId) => {
						await ctx.uiWorkspace.openWorkspace(workspaceId);
					}
				})
			}, RemoteHostsHome));
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map
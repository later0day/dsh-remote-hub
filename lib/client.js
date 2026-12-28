window.__ModuleLoader__.load({
	id: "dsh-remote-hub",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react = require("react");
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
			technicalDetails: "Technical details",
			revokedHosts: "{count} revoked hosts",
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
			localProjects: "Local projects",
			addLocalProject: "Add local project…",
			addRemoteProject: "Add remote project…",
			searchProjects: "Search projects or hosts",
			loadingProjects: "Loading projects…",
			noMatchingProjects: "No matching projects",
			newProject: "New project",
			newProjectDescription: "Choose where the project files and operations live.",
			projectLocation: "Project location",
			local: "Local",
			remote: "Remote",
			localDescription: "Use a directory on this DSH host and open it as a standard workspace.",
			chooseLocal: "Choose local workspace",
			localProjectOpenFailed: "Could not open the selected local workspace.",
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
			projectCreatedAndSelected: "Remote project created and selected.",
			projectCreatedAndOpening: "Remote project created. Opening its DSH workspace…",
			projectOpenFailed: "Could not open the remote project as a DSH workspace.",
			projectHostOffline: "Reconnect the remote host before opening this project.",
			openingProject: "Opening…",
			openRemoteProject: "Open project",
			remoteProjectCount: "{count} remote projects",
			remoteProjects: "Remote projects",
			remoteProjectsDescription: "Choose an existing remote project or create one on an online host.",
			existingRemoteProjects: "Existing remote projects",
			noRemoteProjects: "No remote projects are registered yet.",
			createRemoteProject: "Create remote project",
			browseExistingProjects: "Browse {count} existing remote projects",
			projectsLoadFailedShort: "Remote projects unavailable",
			remoteEntrySummary: "{online} online · {projects} projects",
			selectedRemoteSummary: "{host} · {state}",
			selectedRemoteProject: "Selected remote project",
			remoteProject: "Remote project",
			selectRemoteProject: "Select project",
			selected: "Selected",
			chooseRemoteProject: "Choose a remote project to view its details.",
			projectId: "Project ID",
			createdAt: "Created",
			remoteProjectScopeTitle: "Remote project scope",
			remoteProjectScope: "Opening this project loads a native DSH workspace in Standard agent mode. Conversations created there run file tools and shell commands against this directory on the remote host; PTC mode stays unavailable until its runtime can execute remotely.",
			localTabHint: "This DSH host",
			remoteTabHint: "Enrolled environment",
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
			technicalDetails: "技术详情",
			revokedHosts: "{count} 台已撤销主机",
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
			localProjects: "本地项目",
			addLocalProject: "添加本地项目…",
			addRemoteProject: "添加远程项目…",
			searchProjects: "搜索项目或主机",
			loadingProjects: "正在加载项目…",
			noMatchingProjects: "没有匹配的项目",
			newProject: "新建项目",
			newProjectDescription: "选择项目文件和操作所在的位置",
			projectLocation: "项目位置",
			local: "本地",
			remote: "远程",
			localDescription: "选择当前 DSH 主机上的目录，并作为标准工作区打开",
			chooseLocal: "选择本地工作区",
			localProjectOpenFailed: "无法打开所选本地工作区",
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
			projectCreatedAndSelected: "远程项目已创建并选中",
			projectCreatedAndOpening: "远程项目已创建，正在打开 DSH 工作区…",
			projectOpenFailed: "无法将远程项目作为 DSH 工作区打开",
			projectHostOffline: "请先重新连接远程主机，再打开此项目",
			openingProject: "正在打开…",
			openRemoteProject: "打开项目",
			remoteProjectCount: "{count} 个远程项目",
			remoteProjects: "远程项目",
			remoteProjectsDescription: "选择已有远程项目，或在在线主机上创建新项目",
			existingRemoteProjects: "已有远程项目",
			noRemoteProjects: "尚未登记远程项目",
			createRemoteProject: "创建远程项目",
			browseExistingProjects: "浏览已有的 {count} 个远程项目",
			projectsLoadFailedShort: "远程项目暂不可用",
			remoteEntrySummary: "{online} 台在线 · {projects} 个项目",
			selectedRemoteSummary: "{host} · {state}",
			selectedRemoteProject: "已选远程项目",
			remoteProject: "远程项目",
			selectRemoteProject: "选择项目",
			selected: "已选择",
			chooseRemoteProject: "选择一个远程项目以查看详情",
			projectId: "项目 ID",
			createdAt: "创建时间",
			remoteProjectScopeTitle: "远程项目作用域",
			remoteProjectScope: "打开后会以标准 Agent 模式加载一个原生 DSH 工作区；在其中创建的会话会把文件工具和 Shell 命令执行到远程主机的这个目录。PTC 运行时支持远程执行前，远程项目暂不启用 PTC 模式。",
			localTabHint: "当前 DSH 主机",
			remoteTabHint: "已登记的远程环境",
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
				workspaceId: requiredString(value, "workspaceId"),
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
		// src/client/projectPickerModel.ts
		/** Use Workspace identity to join locations, and offer only online remote projects for selection. */
		function projectChoices(workspaces, projects, hosts, query) {
			const remoteByWorkspace = new Map(projects.map((project) => [project.workspaceId, project]));
			const hostById = new Map(hosts.map((host) => [host.id, host]));
			const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
			return workspaces.map((workspace) => {
				const remote = remoteByWorkspace.get(workspace.workspaceId);
				const host = remote === void 0 ? void 0 : hostById.get(remote.hostId);
				return {
					workspaceId: workspace.workspaceId,
					title: workspace.title || remote?.title || workspace.path.split(/[\\/]/u).filter(Boolean).at(-1) || workspace.path,
					path: remote?.remotePath ?? workspace.path,
					...remote === void 0 ? {} : {
						remote,
						hostLabel: host?.label || remote.hostId,
						state: host?.state ?? remote.connectionState
					}
				};
			}).filter((choice) => {
				if (choice.remote !== void 0 && choice.state !== "online") return false;
				const text = [
					choice.title,
					choice.path,
					choice.hostLabel
				].join(" ").toLocaleLowerCase();
				return terms.every((term) => text.includes(term));
			});
		}
		/** Preserve the hero owner's draft transfer, pending selection and native navigation. */
		function pickProject(choice, onPick) {
			if (choice.remote !== void 0 && choice.state !== "online") return false;
			onPick(choice.workspaceId);
			return true;
		}
		// \0dsh-remote-hub-css:/var/tmp/dsh-rc1-20261229/plugin/dsh-remote-hub/src/client/WorkspaceProjectPicker.module.css.mjs
		const css$1 = ".tj6OJG_menu{box-sizing:border-box;width:min(360px,100vw - 24px);max-width:calc(100vw - 24px)}.tj6OJG_row{flex-direction:column;flex:1;gap:2px;min-width:0;padding-block:2px;display:flex}.tj6OJG_title,.tj6OJG_path,.tj6OJG_host{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.tj6OJG_title{color:var(--dsw-alias-label-primary)}.tj6OJG_details{min-width:0;color:var(--dsw-alias-label-tertiary);align-items:center;gap:6px;font-size:11px;line-height:16px;display:flex}.tj6OJG_host{max-width:180px}.tj6OJG_createModal{width:min(480px,100vw - 32px)}.tj6OJG_form,.tj6OJG_field{flex-direction:column;gap:8px;min-width:0;display:flex}.tj6OJG_form{gap:16px}.tj6OJG_field{font-size:13px}.tj6OJG_field select{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-base);width:100%;min-height:36px;color:var(--dsw-alias-label-primary);font:inherit;padding:7px 10px}.tj6OJG_field select:focus-visible{outline:1px solid var(--dsw-alias-brand-primary)}.tj6OJG_hint{color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;margin:0;font-size:12px}.tj6OJG_error{color:var(--dsw-alias-state-error-primary);margin:0;font-size:13px}.tj6OJG_actions{flex-wrap:wrap;justify-content:flex-end;gap:8px;display:flex}";
		const tagId$1 = "dsh-remote-hub/WorkspaceProjectPicker.module.css";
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
		var WorkspaceProjectPicker_module_css_default = {
			"actions": "tj6OJG_actions",
			"createModal": "tj6OJG_createModal",
			"details": "tj6OJG_details",
			"error": "tj6OJG_error",
			"field": "tj6OJG_field",
			"form": "tj6OJG_form",
			"hint": "tj6OJG_hint",
			"host": "tj6OJG_host",
			"menu": "tj6OJG_menu",
			"path": "tj6OJG_path",
			"row": "tj6OJG_row",
			"title": "tj6OJG_title"
		};
		// src/client/WorkspaceProjectPicker.tsx
		/** The native hero Workspace control's unified local and remote project menu. */
		const ADD_LOCAL = "::remote-hub:add-local";
		const ADD_REMOTE = "::remote-hub:add-remote";
		const RETRY = "::remote-hub:retry";
		const EMPTY_PROJECTS = {
			projects: [],
			remoteRoots: []
		};
		/** Keep native onPick ownership so changing projects also moves the composer's draft. */
		function WorkspaceProjectPicker({ open, anchorRef, selectedId, onPick, onClose, t, renderFactorySlot, useWorkspaces, useRemoteHosts, useDirectoryAvailable, listRemoteProjects, createRemoteProject, createWorkspace }) {
			const workspaces = useWorkspaces((state) => state);
			const hosts = useRemoteHosts((state) => state);
			const directoryAvailable = useDirectoryAvailable((available) => available);
			const workspaceKey = workspaces.items.map((workspace) => workspace.workspaceId).sort().join("\0");
			const [loadedKey, setLoadedKey] = (0, react.useState)(null);
			const [inventory, setInventory] = (0, react.useState)(EMPTY_PROJECTS);
			const [status, setStatus] = (0, react.useState)("loading");
			const [query, setQuery] = (0, react.useState)("");
			const [retry, setRetry] = (0, react.useState)(0);
			const [directoryOpen, setDirectoryOpen] = (0, react.useState)(false);
			const [remoteOpen, setRemoteOpen] = (0, react.useState)(false);
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [hostId, setHostId] = (0, react.useState)("");
			const [path, setPath] = (0, react.useState)("");
			const [title, setTitle] = (0, react.useState)("");
			const adopting = (0, react.useRef)(false);
			const lifetime = (0, react.useRef)(null);
			const absentAnchor = (0, react.useRef)(null);
			const formId = (0, react.useId)();
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				lifetime.current = controller;
				return () => {
					controller.abort();
				};
			}, []);
			(0, react.useEffect)(() => {
				if (!open) {
					setQuery("");
					return;
				}
				if (workspaces.phase !== "ready") return;
				const controller = new AbortController();
				setStatus("loading");
				listRemoteProjects(controller.signal).then((next) => {
					if (controller.signal.aborted) return;
					setInventory(next);
					setLoadedKey(workspaceKey);
					setStatus("ready");
				}, () => {
					if (!controller.signal.aborted) setStatus("error");
				});
				return () => {
					controller.abort();
				};
			}, [
				open,
				retry,
				listRemoteProjects,
				workspaceKey,
				workspaces.phase
			]);
			(0, react.useEffect)(() => {
				if (!directoryAvailable) setDirectoryOpen(false);
			}, [directoryAvailable]);
			const onlineHosts = hosts.hosts.filter((host) => host.state === "online");
			const inventoryReady = status === "ready" && loadedKey === workspaceKey && workspaces.phase === "ready";
			const choices = (0, react.useMemo)(() => inventoryReady ? projectChoices(workspaces.items, inventory.projects, hosts.hosts, query) : [], [
				workspaces.items,
				inventory.projects,
				hosts.hosts,
				query,
				inventoryReady
			]);
			const pick = (0, react.useCallback)((choice) => {
				if (adopting.current) return;
				pickProject(choice, onPick);
			}, [onPick]);
			async function adoptDirectory(selectedPath) {
				if (adopting.current) return;
				adopting.current = true;
				setBusy(true);
				setError(null);
				const signal = lifetime.current?.signal;
				try {
					const workspace = await createWorkspace(selectedPath);
					if (signal?.aborted) return;
					setDirectoryOpen(false);
					onPick(workspace.workspaceId);
				} catch {
					if (!signal?.aborted) {
						setDirectoryOpen(false);
						setError(t("localProjectOpenFailed"));
					}
				} finally {
					adopting.current = false;
					if (!signal?.aborted) setBusy(false);
				}
			}
			async function submitRemote() {
				if (adopting.current) return;
				if (!onlineHosts.some((host) => host.id === hostId)) {
					setError(t("hostRequired"));
					return;
				}
				if (!path.startsWith("/")) {
					setError(t("absolutePathRequired"));
					return;
				}
				adopting.current = true;
				setBusy(true);
				setError(null);
				const signal = lifetime.current?.signal;
				try {
					const project = await createRemoteProject({
						hostId,
						remotePath: path,
						title: title.trim() || void 0
					}, signal);
					if (signal?.aborted) return;
					setInventory((current) => ({
						...current,
						projects: [...current.projects.filter((item) => item.id !== project.id), project]
					}));
					setRemoteOpen(false);
					onPick(project.workspaceId);
				} catch {
					if (!signal?.aborted) setError(t("projectCreateFailed"));
				} finally {
					adopting.current = false;
					if (!signal?.aborted) setBusy(false);
				}
			}
			function select(id) {
				if (adopting.current || directoryOpen || remoteOpen) return;
				if (id === RETRY) {
					setRetry((value) => value + 1);
					return;
				}
				if (id === ADD_LOCAL) {
					if (!directoryAvailable) return;
					setError(null);
					setDirectoryOpen(true);
					onClose();
					return;
				}
				if (id === ADD_REMOTE) {
					setError(null);
					setHostId(onlineHosts[0]?.id ?? "");
					setPath(inventory.remoteRoots[0] ?? "");
					setTitle("");
					setRemoteOpen(true);
					onClose();
					return;
				}
				const choice = choices.find((item) => item.workspaceId === id);
				if (choice !== void 0) pick(choice);
			}
			function entries(remote) {
				const group = choices.filter((choice) => choice.remote !== void 0 === remote);
				if (group.length === 0) return [];
				return [{
					type: "label",
					id: remote ? "::remote-label" : "::local-label",
					text: t(remote ? "remoteProjects" : "localProjects")
				}, ...group.map((choice) => ({
					id: choice.workspaceId,
					disabled: busy || remote && choice.state !== "online",
					icon: remote ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconGlobeOutlineRegular, { size: 18 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFolderCloseRegular, { size: 18 }),
					label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: WorkspaceProjectPicker_module_css_default.row,
						title: choice.path,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WorkspaceProjectPicker_module_css_default.title,
							children: choice.title
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WorkspaceProjectPicker_module_css_default.details,
							children: remote ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: WorkspaceProjectPicker_module_css_default.host,
									children: choice.hostLabel
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
									size: 6,
									state: choice.state === "online" ? "done" : choice.state === "revoked" ? "error" : "idle"
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(choice.state) })
							] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: WorkspaceProjectPicker_module_css_default.path,
								children: choice.path
							})
						})]
					})
				}))];
			}
			const items = status === "error" ? [{
				type: "label",
				id: "::error",
				text: t("projectsLoadFailedShort")
			}, {
				id: RETRY,
				label: t("refresh")
			}] : !inventoryReady ? [{
				type: "label",
				id: "::loading",
				text: t("loadingProjects")
			}] : [...entries(false), ...entries(true)];
			const footer = [...directoryAvailable ? [{
				id: ADD_LOCAL,
				label: t("addLocalProject"),
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlusOutlineRegular, { size: 18 }),
				disabled: busy
			}] : [], {
				id: ADD_REMOTE,
				label: t("addRemoteProject"),
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconGlobeOutlineRegular, { size: 18 }),
				disabled: busy || !inventoryReady
			}];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
					open: open && !directoryOpen && !remoteOpen && error === null,
					anchor: null,
					anchorRef: anchorRef ?? absentAnchor,
					items,
					footer,
					listClassName: WorkspaceProjectPicker_module_css_default.menu,
					maxVisibleRows: 8,
					portal: true,
					selectedId,
					onSelect: select,
					onClose,
					search: {
						label: t("searchProjects"),
						value: query,
						onChange: setQuery,
						emptyMessage: t("noMatchingProjects"),
						skipAutoFocusOnTouch: true
					}
				}),
				renderFactorySlot("directory.browser", {
					open: directoryOpen,
					busy,
					onPicked: (selectedPath) => {
						adoptDirectory(selectedPath);
					},
					onCancel: () => {
						if (!adopting.current) setDirectoryOpen(false);
					},
					onError: () => {
						setDirectoryOpen(false);
						setError(t("localProjectOpenFailed"));
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: remoteOpen,
					title: t("addRemoteProject"),
					description: t("remoteTabHint"),
					closeLabel: t("close"),
					className: WorkspaceProjectPicker_module_css_default.createModal,
					onClose: () => {
						if (!adopting.current) {
							setRemoteOpen(false);
							setError(null);
						}
					},
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("form", {
						className: WorkspaceProjectPicker_module_css_default.form,
						onSubmit: (event) => {
							event.preventDefault();
							submitRemote();
						},
						children: [
							onlineHosts.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: WorkspaceProjectPicker_module_css_default.hint,
								children: t("noOnlineHosts")
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: WorkspaceProjectPicker_module_css_default.field,
									htmlFor: `${formId}-host`,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remoteHost") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
										id: `${formId}-host`,
										value: hostId,
										onChange: (event) => {
											setHostId(event.currentTarget.value);
										},
										disabled: busy,
										children: onlineHosts.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
											value: host.id,
											children: host.label
										}, host.id))
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: WorkspaceProjectPicker_module_css_default.field,
									htmlFor: `${formId}-path`,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remoteDirectory") }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
											id: `${formId}-path`,
											value: path,
											onChange: (event) => {
												setPath(event.currentTarget.value);
											},
											disabled: busy
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
											className: WorkspaceProjectPicker_module_css_default.hint,
											children: inventory.remoteRoots.length > 0 ? t("remoteRoots", { roots: inventory.remoteRoots.join(", ") }) : t("remoteRootsUnavailable")
										})
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: WorkspaceProjectPicker_module_css_default.field,
									htmlFor: `${formId}-title`,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("projectName") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
										id: `${formId}-title`,
										value: title,
										onChange: (event) => {
											setTitle(event.currentTarget.value);
										},
										placeholder: t("projectNameOptional"),
										disabled: busy
									})]
								})
							] }),
							error !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: WorkspaceProjectPicker_module_css_default.error,
								role: "alert",
								children: error
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: WorkspaceProjectPicker_module_css_default.actions,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
									type: "button",
									variant: "ghost",
									disabled: busy,
									onClick: () => {
										setRemoteOpen(false);
										setError(null);
									},
									children: t("cancel")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
									type: "submit",
									variant: "primary",
									disabled: busy || onlineHosts.length === 0 || inventory.remoteRoots.length === 0,
									children: busy ? t("creating") : t("createProject")
								})]
							})
						]
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: error !== null && !remoteOpen,
					title: t("localProjectOpenFailed"),
					closeLabel: t("close"),
					onClose: () => {
						setError(null);
						onClose();
					},
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						role: "alert",
						children: error
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						onClick: () => {
							setError(null);
							onClose();
						},
						children: t("close")
					})]
				})
			] });
		}
		// \0dsh-remote-hub-css:/var/tmp/dsh-rc1-20261229/plugin/dsh-remote-hub/src/client/RemoteHostsSection.module.css.mjs
		const css = "._3mKOZa_section{min-width:0;color:var(--dsw-alias-label-primary);flex-direction:column;gap:12px;padding:6px 0;display:flex;container-type:inline-size}._3mKOZa_header,._3mKOZa_cardHeader,._3mKOZa_identity,._3mKOZa_error{align-items:center;min-width:0;display:flex}._3mKOZa_header{justify-content:space-between;align-items:flex-start;gap:14px}._3mKOZa_heading{flex-direction:column;flex:1;gap:3px;min-width:0;display:flex}._3mKOZa_title{margin:0;font-size:15px;font-weight:600;line-height:22px}._3mKOZa_description,._3mKOZa_summary,._3mKOZa_hostSummary{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;margin:0;font-size:12px;line-height:18px}._3mKOZa_summary{color:var(--dsw-alias-label-tertiary)}._3mKOZa_error{border:.5px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-lg);color:var(--dsw-alias-state-error-primary);justify-content:space-between;gap:12px;padding:9px 11px;font-size:12px;line-height:18px}._3mKOZa_hosts{grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:9px;min-width:0;display:grid}._3mKOZa_card{border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);flex-direction:column;gap:9px;min-width:0;padding:12px;display:flex}._3mKOZa_card[data-state=online]{box-shadow:inset 2px 0 0 var(--dsw-alias-state-success-primary)}._3mKOZa_card[data-state=revoked]{background:color-mix(in srgb, var(--dsw-alias-settings-card-fill) 88%, transparent)}._3mKOZa_cardHeader{justify-content:space-between;gap:10px}._3mKOZa_identity{flex:1;gap:9px}._3mKOZa_identityText{flex-direction:column;min-width:0;display:flex}._3mKOZa_hostLabel{text-overflow:ellipsis;white-space:nowrap;margin:0;font-size:13px;font-weight:600;line-height:19px;overflow:hidden}._3mKOZa_hostState,._3mKOZa_capabilitiesLabel,._3mKOZa_muted{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}._3mKOZa_generation{flex:none}._3mKOZa_hostSummary{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;overflow:hidden}._3mKOZa_details{grid-template-columns:max-content minmax(0,1fr);gap:4px 10px;min-width:0;margin:0;font-size:12px;line-height:18px;display:grid}._3mKOZa_details dt{color:var(--dsw-alias-label-tertiary)}._3mKOZa_details dd{overflow-wrap:anywhere;min-width:0;color:var(--dsw-alias-label-secondary);margin:0}._3mKOZa_details code{color:inherit;font-family:var(--dsw-font-mono,ui-monospace, SFMono-Regular, Menlo, monospace);word-break:break-all;font-size:11px}._3mKOZa_technicalDetails,._3mKOZa_revokedGroup{min-width:0}._3mKOZa_technicalDetails>summary,._3mKOZa_revokedGroup>summary{width:max-content;max-width:100%;color:var(--dsw-alias-label-tertiary);cursor:pointer;user-select:none;font-size:11px;line-height:17px}._3mKOZa_technicalDetails[open]>summary{margin-bottom:8px}._3mKOZa_capabilities{flex-direction:column;gap:5px;min-width:0;margin-top:8px;display:flex}._3mKOZa_tags{flex-wrap:wrap;gap:5px;min-width:0;display:flex}._3mKOZa_tag{white-space:normal;overflow-wrap:anywhere;max-width:100%}._3mKOZa_revokedGroup{padding-top:1px}._3mKOZa_revokedGroup>summary{margin-bottom:8px;font-size:12px}._3mKOZa_revokedGroup:not([open])>summary{margin-bottom:0}._3mKOZa_empty{border:.5px dashed var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);color:var(--dsw-alias-label-tertiary);text-align:center;padding:24px 14px;font-size:12px;line-height:18px}._3mKOZa_skeleton{min-height:128px}._3mKOZa_skeletonTitle,._3mKOZa_skeletonLine,._3mKOZa_skeletonShort{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-skeleton)}._3mKOZa_skeletonTitle{width:42%;height:16px}._3mKOZa_skeletonLine{width:100%;height:10px}._3mKOZa_skeletonShort{width:64%;height:10px}@container (width<=420px){._3mKOZa_header,._3mKOZa_error{flex-direction:column;align-items:stretch}._3mKOZa_header button,._3mKOZa_error button{align-self:flex-start}}";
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
			"capabilities": "_3mKOZa_capabilities",
			"capabilitiesLabel": "_3mKOZa_capabilitiesLabel",
			"card": "_3mKOZa_card",
			"cardHeader": "_3mKOZa_cardHeader",
			"description": "_3mKOZa_description",
			"details": "_3mKOZa_details",
			"empty": "_3mKOZa_empty",
			"error": "_3mKOZa_error",
			"generation": "_3mKOZa_generation",
			"header": "_3mKOZa_header",
			"heading": "_3mKOZa_heading",
			"hostLabel": "_3mKOZa_hostLabel",
			"hosts": "_3mKOZa_hosts",
			"hostState": "_3mKOZa_hostState",
			"hostSummary": "_3mKOZa_hostSummary",
			"identity": "_3mKOZa_identity",
			"identityText": "_3mKOZa_identityText",
			"muted": "_3mKOZa_muted",
			"revokedGroup": "_3mKOZa_revokedGroup",
			"section": "_3mKOZa_section",
			"skeleton": "_3mKOZa_skeleton",
			"skeletonLine": "_3mKOZa_skeletonLine",
			"skeletonShort": "_3mKOZa_skeletonShort",
			"skeletonTitle": "_3mKOZa_skeletonTitle",
			"summary": "_3mKOZa_summary",
			"tag": "_3mKOZa_tag",
			"tags": "_3mKOZa_tags",
			"technicalDetails": "_3mKOZa_technicalDetails",
			"title": "_3mKOZa_title"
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
			const activeHosts = snapshot.hosts.filter((host) => host.state !== "revoked");
			const revokedHosts = snapshot.hosts.filter((host) => host.state === "revoked");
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
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [activeHosts.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: RemoteHostsSection_module_css_default.hosts,
						children: activeHosts.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HostCard, {
							host,
							t,
							timestampFormatter
						}, host.id))
					}), revokedHosts.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
						className: RemoteHostsSection_module_css_default.revokedGroup,
						open: activeHosts.length === 0 || void 0,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: t("revokedHosts", { count: revokedHosts.length }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: RemoteHostsSection_module_css_default.hosts,
							children: revokedHosts.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HostCard, {
								host,
								t,
								timestampFormatter
							}, host.id))
						})]
					})] })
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
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
						className: RemoteHostsSection_module_css_default.hostSummary,
						children: [
							host.hostname,
							" · ",
							host.os,
							"/",
							host.arch
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
						className: RemoteHostsSection_module_css_default.details,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
							label: t("address"),
							value: host.remoteAddress ?? t("never")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
							label: t("heartbeat"),
							value: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Timestamp, {
								value: host.lastHeartbeatAt,
								empty: t("never"),
								formatter: timestampFormatter
							})
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
						className: RemoteHostsSection_module_css_default.technicalDetails,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: t("technicalDetails") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dl", {
								className: RemoteHostsSection_module_css_default.details,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Detail, {
									label: t("deviceId"),
									value: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: host.id })
								})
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
		/** Browser services consumed by settings and project navigation. */
		const inject = [
			"slots",
			"locale",
			"workspaces"
		];
		const MAX_TIMER_MS = 2147483647;
		function timerMilliseconds(seconds, fallback) {
			return Math.min((seconds ?? fallback) * 1e3, MAX_TIMER_MS);
		}
		/**
		* Register localized host settings and native remote-project navigation.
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
			const directoryAvailable = {
				getSnapshot: () => ctx.slots.entriesOfSlot("conversation.hero.workspace.directoryFlow").length > 0,
				subscribe: (listener) => ctx.slots.subscribe("conversation.hero.workspace.directoryFlow", listener)
			};
			ctx.slots.inject("conversation.hero.workspace", () => ctx.slots.register({
				name: "conversation.hero.workspace",
				priority: -100,
				locale: "remoteHosts",
				inject: () => ({
					hooks: {
						remoteHosts: controller.source,
						directoryAvailable
					},
					listRemoteProjects,
					createRemoteProject,
					createWorkspace: (path) => ctx.workspaces.create({ path })
				})
			}, WorkspaceProjectPicker));
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map
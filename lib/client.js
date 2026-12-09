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
			projectCreatedAndSelected: "Remote project created and selected.",
			remoteProjectCount: "{count} remote projects",
			remoteProjects: "Remote projects",
			remoteProjectsDescription: "Choose an existing remote project or create one on an online host.",
			existingRemoteProjects: "Existing remote projects",
			noRemoteProjects: "No remote projects are registered yet.",
			createRemoteProject: "Create remote project",
			browseExistingProjects: "Browse {count} existing remote projects",
			projectsLoadFailedShort: "Remote projects unavailable",
			selectedRemoteProject: "Selected remote project",
			remoteProject: "Remote project",
			selectRemoteProject: "Select project",
			selected: "Selected",
			chooseRemoteProject: "Choose a remote project to view its details.",
			projectId: "Project ID",
			createdAt: "Created",
			remoteProjectScopeTitle: "Remote project scope",
			remoteProjectScope: "This browser remembers the selection. Remote file, command, terminal, and MCP operations address this project by its project ID; native DSH conversations still use local workspaces in this release.",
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
			projectCreatedAndSelected: "远程项目已创建并选中",
			remoteProjectCount: "{count} 个远程项目",
			remoteProjects: "远程项目",
			remoteProjectsDescription: "选择已有远程项目，或在在线主机上创建新项目",
			existingRemoteProjects: "已有远程项目",
			noRemoteProjects: "尚未登记远程项目",
			createRemoteProject: "创建远程项目",
			browseExistingProjects: "浏览已有的 {count} 个远程项目",
			projectsLoadFailedShort: "远程项目暂不可用",
			selectedRemoteProject: "已选远程项目",
			remoteProject: "远程项目",
			selectRemoteProject: "选择项目",
			selected: "已选择",
			chooseRemoteProject: "选择一个远程项目以查看详情",
			projectId: "项目 ID",
			createdAt: "创建时间",
			remoteProjectScopeTitle: "远程项目作用域",
			remoteProjectScope: "此浏览器会记住当前选择。远程文件、命令、终端和 MCP 操作通过项目 ID 定位该项目；当前版本的 DSH 原生会话仍使用本地工作区。",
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
		// src/client/remoteProjectSelection.ts
		/** Browser-local selection for the remote-project panel. */
		const SELECTED_PROJECT_KEY = "dsh-remote-hub:selected-project";
		function browserStorage() {
			try {
				return globalThis.localStorage;
			} catch {
				return;
			}
		}
		/** Read the project most recently selected in this browser. */
		function readSelectedRemoteProjectId(storage) {
			try {
				return (storage ?? browserStorage())?.getItem(SELECTED_PROJECT_KEY)?.trim() || null;
			} catch {
				return null;
			}
		}
		/** Persist or clear the browser's current remote-project selection. */
		function writeSelectedRemoteProjectId(id, storage) {
			try {
				const target = storage ?? browserStorage();
				if (id === null) target?.removeItem(SELECTED_PROJECT_KEY);
				else target?.setItem(SELECTED_PROJECT_KEY, id);
			} catch {}
		}
		// \0dsh-remote-hub-css:/var/tmp/dsh-remote-hub/src/client/RemoteHostsHome.module.css.mjs
		const css$1 = ".spGEaG_wrapper{min-width:0;min-height:100%;position:relative}.spGEaG_dashboard{z-index:2;box-sizing:border-box;border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:color-mix(in srgb, var(--dsw-alias-settings-card-fill) 94%, transparent);width:min(356px,100% - 44px);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-panel);backdrop-filter:blur(18px);position:absolute;top:20px;right:22px;overflow:hidden}.spGEaG_dashboardHeader,.spGEaG_dashboardFooter,.spGEaG_dashboardTitleGroup,.spGEaG_hostRow,.spGEaG_projectListHeader,.spGEaG_projectDetailHeading,.spGEaG_projectActions,.spGEaG_modalActions{align-items:center;display:flex}.spGEaG_dashboardHeader{justify-content:space-between;gap:12px;min-width:0;padding:12px 12px 10px}.spGEaG_dashboardTitleGroup{gap:9px;min-width:0}.spGEaG_dashboardTitleGroup>div{min-width:0}.spGEaG_remoteGlyph{border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);width:28px;height:28px;color:var(--dsw-alias-label-secondary);flex:none;place-items:center;font-size:20px;line-height:1;display:grid}.spGEaG_dashboardTitle,.spGEaG_dashboardSummary,.spGEaG_dashboardMessage,.spGEaG_dashboardFooter,.spGEaG_projectNotice p,.spGEaG_localPanel p,.spGEaG_projectEmpty p,.spGEaG_detailEmpty,.spGEaG_formError,.spGEaG_formSuccess,.spGEaG_fieldHint{margin:0}.spGEaG_dashboardTitle{text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600;line-height:18px;overflow:hidden}.spGEaG_dashboardSummary,.spGEaG_dashboardMessage,.spGEaG_dashboardFooter,.spGEaG_hostPlatform,.spGEaG_stateLabel,.spGEaG_selectedEyebrow,.spGEaG_projectRowMain span,.spGEaG_detailEyebrow,.spGEaG_projectFacts dt,.spGEaG_fieldHint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:17px}.spGEaG_dashboardBody{flex-direction:column;gap:8px;padding:0 12px 12px;display:flex}.spGEaG_dashboardMessage{text-align:center;padding:12px 0}.spGEaG_hostList{border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);flex-direction:column;gap:2px;padding:4px;display:flex}.spGEaG_hostRow{grid-template-columns:auto minmax(72px,1fr) minmax(0,auto) auto;gap:7px;min-width:0;padding:4px 5px;display:grid}.spGEaG_hostLabel,.spGEaG_hostPlatform,.spGEaG_stateLabel{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.spGEaG_hostLabel{font-size:12px;font-weight:500;line-height:17px}.spGEaG_selectedProject{border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-base);width:100%;min-width:0;color:inherit;font:inherit;text-align:left;cursor:pointer;justify-content:space-between;align-items:center;gap:10px;padding:9px 10px;display:flex}.spGEaG_selectedProject:hover,.spGEaG_projectRow:hover,.spGEaG_projectRow[data-active],.spGEaG_locationTabs button:hover,.spGEaG_locationTabs button[data-active]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}.spGEaG_selectedProjectCopy,.spGEaG_projectRowMain,.spGEaG_projectRowMeta{min-width:0;display:flex}.spGEaG_selectedProjectCopy,.spGEaG_projectRowMain{flex-direction:column}.spGEaG_selectedProjectCopy strong,.spGEaG_selectedProjectCopy code,.spGEaG_projectRowMain strong,.spGEaG_projectRowMain code{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.spGEaG_selectedProjectCopy strong,.spGEaG_projectRowMain strong{font-size:13px;line-height:18px}.spGEaG_selectedProjectCopy code,.spGEaG_projectRowMain code{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}.spGEaG_dashboardFooter{justify-content:flex-end;gap:8px;min-width:0}.spGEaG_projectCountButton,.spGEaG_existingProjectsLink{min-width:0;color:var(--dsw-alias-label-secondary);font:inherit;text-align:left;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;background:0 0;border:0;margin-right:auto;padding:0;overflow:hidden}.spGEaG_projectCountButton:hover,.spGEaG_existingProjectsLink:hover{color:var(--dsw-alias-brand-primary);text-decoration:underline}.spGEaG_projectModal{width:min(820px,100vw - 32px);max-width:820px}.spGEaG_createModal{width:min(520px,100vw - 24px);max-width:520px}.spGEaG_projectModalContent{max-height:min(720px,100vh - 80px)}.spGEaG_projectBrowser{border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-xl);grid-template-columns:minmax(230px,.85fr) minmax(290px,1.15fr);min-height:350px;display:grid;overflow:hidden}.spGEaG_projectListPane,.spGEaG_projectDetail,.spGEaG_remoteForm,.spGEaG_localPanel{flex-direction:column;min-width:0;display:flex}.spGEaG_projectListPane{border-right:.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);gap:10px;padding:12px}.spGEaG_projectListHeader,.spGEaG_projectDetailHeading,.spGEaG_projectActions,.spGEaG_modalActions{justify-content:space-between;gap:12px}.spGEaG_paneLabel,.spGEaG_field>span{color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:500;line-height:18px}.spGEaG_projectRows{flex-direction:column;flex:1;gap:5px;min-height:0;display:flex;overflow:auto}.spGEaG_projectRow{border-radius:var(--dsw-radius-lg);width:100%;min-width:0;color:inherit;font:inherit;text-align:left;cursor:pointer;background:0 0;border:.5px solid #0000;justify-content:space-between;align-items:center;gap:8px;padding:9px;display:flex}.spGEaG_projectRowMain{flex:1}.spGEaG_projectRowMeta{flex-direction:column;flex:none;align-items:flex-end;gap:4px}.spGEaG_selectedMark{color:var(--dsw-alias-brand-primary);font-size:11px;font-weight:500;line-height:15px}.spGEaG_projectEmpty,.spGEaG_detailEmpty{min-height:160px;color:var(--dsw-alias-label-tertiary);text-align:center;flex:1;place-content:center;justify-items:center;gap:10px;display:grid}.spGEaG_projectDetail{gap:18px;padding:20px}.spGEaG_projectDetailHeading{align-items:flex-start}.spGEaG_projectDetailHeading h3{margin:2px 0 0;font-size:20px;line-height:28px}.spGEaG_projectFacts{gap:0;margin:0;display:grid}.spGEaG_projectFacts>div{border-bottom:.5px solid var(--dsw-alias-border-l3);grid-template-columns:112px minmax(0,1fr);gap:12px;padding:9px 0;display:grid}.spGEaG_projectFacts dt,.spGEaG_projectFacts dd{margin:0}.spGEaG_projectFacts dd{overflow-wrap:anywhere;min-width:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:19px}.spGEaG_projectFacts code{font-size:12px}.spGEaG_projectNotice{border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);padding:11px 12px;font-size:12px;line-height:18px}.spGEaG_projectNotice strong{color:var(--dsw-alias-label-primary);margin-bottom:2px;display:block}.spGEaG_projectActions{margin-top:auto}.spGEaG_locationTabs{grid-template-columns:1fr 1fr;gap:8px;margin-bottom:18px;display:grid}.spGEaG_locationTabs button{border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-base);min-width:0;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;flex-direction:column;gap:2px;padding:10px 12px;display:flex}.spGEaG_locationTabs span{font-size:13px;font-weight:600;line-height:18px}.spGEaG_locationTabs small{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:16px;overflow:hidden}.spGEaG_localPanel,.spGEaG_remoteForm{gap:14px}.spGEaG_field{flex-direction:column;gap:6px;min-width:0;display:flex}.spGEaG_field select{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-base);width:100%;min-height:36px;color:var(--dsw-alias-label-primary);font:inherit;outline:none;padding:7px 10px}.spGEaG_field select:focus-visible{border-color:var(--dsw-alias-brand-primary)}.spGEaG_localPanel p{color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}.spGEaG_existingProjectsLink{width:max-content;max-width:100%;color:var(--dsw-alias-brand-primary);font-size:12px;line-height:18px}.spGEaG_formError,.spGEaG_formSuccess{border-radius:var(--dsw-radius-lg);padding:9px 11px;font-size:12px;line-height:18px}.spGEaG_formError{border:.5px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}.spGEaG_formSuccess{border:.5px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}.spGEaG_fieldHint{overflow-wrap:anywhere}.spGEaG_modalActions{margin-top:2px}@media (width<=700px){.spGEaG_dashboard{width:calc(100% - 20px);top:8px;right:10px}.spGEaG_dashboardHeader{padding:9px 10px}.spGEaG_dashboardBody{display:none}.spGEaG_remoteGlyph{width:26px;height:26px}.spGEaG_projectModal{width:calc(100vw - 16px)}.spGEaG_projectBrowser{flex-direction:column;max-height:calc(100vh - 150px);display:flex;overflow:auto}.spGEaG_projectListPane{border-right:0;border-bottom:.5px solid var(--dsw-alias-border-l3);flex:none;max-height:230px}.spGEaG_projectDetail{flex:none;padding:16px}.spGEaG_projectFacts>div{grid-template-columns:1fr;gap:2px}}@media (pointer:coarse){.spGEaG_remoteForm input,.spGEaG_remoteForm select{font-size:16px}}@media (forced-colors:active){.spGEaG_selectedProject,.spGEaG_projectRow[data-active],.spGEaG_locationTabs button[data-active]{outline:2px solid highlight}}";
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
			"createModal": "spGEaG_createModal",
			"dashboard": "spGEaG_dashboard",
			"dashboardBody": "spGEaG_dashboardBody",
			"dashboardFooter": "spGEaG_dashboardFooter",
			"dashboardHeader": "spGEaG_dashboardHeader",
			"dashboardMessage": "spGEaG_dashboardMessage",
			"dashboardSummary": "spGEaG_dashboardSummary",
			"dashboardTitle": "spGEaG_dashboardTitle",
			"dashboardTitleGroup": "spGEaG_dashboardTitleGroup",
			"detailEmpty": "spGEaG_detailEmpty",
			"detailEyebrow": "spGEaG_detailEyebrow",
			"existingProjectsLink": "spGEaG_existingProjectsLink",
			"field": "spGEaG_field",
			"fieldHint": "spGEaG_fieldHint",
			"formError": "spGEaG_formError",
			"formSuccess": "spGEaG_formSuccess",
			"hostLabel": "spGEaG_hostLabel",
			"hostList": "spGEaG_hostList",
			"hostPlatform": "spGEaG_hostPlatform",
			"hostRow": "spGEaG_hostRow",
			"localPanel": "spGEaG_localPanel",
			"locationTabs": "spGEaG_locationTabs",
			"modalActions": "spGEaG_modalActions",
			"paneLabel": "spGEaG_paneLabel",
			"projectActions": "spGEaG_projectActions",
			"projectBrowser": "spGEaG_projectBrowser",
			"projectCountButton": "spGEaG_projectCountButton",
			"projectDetail": "spGEaG_projectDetail",
			"projectDetailHeading": "spGEaG_projectDetailHeading",
			"projectEmpty": "spGEaG_projectEmpty",
			"projectFacts": "spGEaG_projectFacts",
			"projectListHeader": "spGEaG_projectListHeader",
			"projectListPane": "spGEaG_projectListPane",
			"projectModal": "spGEaG_projectModal",
			"projectModalContent": "spGEaG_projectModalContent",
			"projectNotice": "spGEaG_projectNotice",
			"projectRow": "spGEaG_projectRow",
			"projectRowMain": "spGEaG_projectRowMain",
			"projectRowMeta": "spGEaG_projectRowMeta",
			"projectRows": "spGEaG_projectRows",
			"remoteForm": "spGEaG_remoteForm",
			"remoteGlyph": "spGEaG_remoteGlyph",
			"selectedEyebrow": "spGEaG_selectedEyebrow",
			"selectedMark": "spGEaG_selectedMark",
			"selectedProject": "spGEaG_selectedProject",
			"selectedProjectCopy": "spGEaG_selectedProjectCopy",
			"stateLabel": "spGEaG_stateLabel",
			"wrapper": "spGEaG_wrapper"
		};
		// src/client/RemoteHostsHome.tsx
		/** Dashboard inventory and project picker for remote environments. */
		const EMPTY_PROJECTS = {
			projects: [],
			remoteRoots: []
		};
		function stateTone(state) {
			if (state === "online") return "success";
			if (state === "revoked") return "danger";
			return "neutral";
		}
		function shortId(id) {
			return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
		}
		/** Wrap the empty-session hero with a compact remote inventory and project picker. */
		function RemoteHostsHome({ children, hero, renderFactorySlot, t, useRemoteHosts, listRemoteProjects, createRemoteProject, openLocalWorkspace }) {
			const snapshot = useRemoteHosts((state) => state);
			const [projects, setProjects] = (0, react.useState)(EMPTY_PROJECTS);
			const [projectsError, setProjectsError] = (0, react.useState)(false);
			const [dialogMode, setDialogMode] = (0, react.useState)(null);
			const [locationMode, setLocationMode] = (0, react.useState)("remote");
			const [hostId, setHostId] = (0, react.useState)("");
			const [remotePath, setRemotePath] = (0, react.useState)("");
			const [title, setTitle] = (0, react.useState)("");
			const [submitting, setSubmitting] = (0, react.useState)(false);
			const [submitError, setSubmitError] = (0, react.useState)(null);
			const [created, setCreated] = (0, react.useState)(null);
			const [localPickerOpen, setLocalPickerOpen] = (0, react.useState)(false);
			const [previewProjectId, setPreviewProjectId] = (0, react.useState)(null);
			const [selectedProjectId, setSelectedProjectId] = (0, react.useState)(() => readSelectedRemoteProjectId());
			const localAnchor = (0, react.useRef)(null);
			const onlineHosts = (0, react.useMemo)(() => snapshot.hosts.filter((host) => host.state === "online"), [snapshot.hosts]);
			const activeHosts = (0, react.useMemo)(() => snapshot.hosts.filter((host) => host.state !== "revoked"), [snapshot.hosts]);
			const selectedProject = projects.projects.find((project) => project.id === selectedProjectId);
			const previewProject = projects.projects.find((project) => project.id === previewProjectId) ?? projects.projects[0];
			const hostById = (0, react.useMemo)(() => new Map(snapshot.hosts.map((host) => [host.id, host])), [snapshot.hosts]);
			const loadProjects = (0, react.useCallback)(async (signal) => {
				try {
					const next = await listRemoteProjects(signal);
					if (signal?.aborted) return;
					setProjects(next);
					setProjectsError(false);
					setRemotePath((current) => current || next.remoteRoots[0] || "");
					setSelectedProjectId((current) => {
						if (current === null || next.projects.some((project) => project.id === current)) return current;
						writeSelectedRemoteProjectId(null);
						return null;
					});
				} catch (error) {
					if (signal?.aborted || error instanceof DOMException && error.name === "AbortError") return;
					setProjectsError(true);
				}
			}, [listRemoteProjects]);
			(0, react.useEffect)(() => {
				if (!hero) return;
				const request = new AbortController();
				loadProjects(request.signal);
				return () => {
					request.abort();
				};
			}, [hero, loadProjects]);
			(0, react.useEffect)(() => {
				if (hero) return;
				setDialogMode(null);
				setLocalPickerOpen(false);
			}, [hero]);
			(0, react.useEffect)(() => {
				if (onlineHosts.length === 0) {
					if (hostId !== "") setHostId("");
					return;
				}
				if (!onlineHosts.some((host) => host.id === hostId)) setHostId(onlineHosts[0].id);
			}, [hostId, onlineHosts]);
			function selectProject(project) {
				setSelectedProjectId(project.id);
				writeSelectedRemoteProjectId(project.id);
				setDialogMode(null);
			}
			function openProjects(projectId) {
				setPreviewProjectId(projectId ?? selectedProjectId ?? projects.projects[0]?.id ?? null);
				setCreated(null);
				setSubmitError(null);
				setDialogMode("projects");
				loadProjects();
			}
			function openCreate() {
				setLocationMode("remote");
				setLocalPickerOpen(false);
				setCreated(null);
				setSubmitError(null);
				setDialogMode("create");
				loadProjects();
			}
			async function submitRemoteProject() {
				if (submitting) return;
				if (!onlineHosts.some((host) => host.id === hostId)) {
					setSubmitError(t("hostRequired"));
					return;
				}
				if (!remotePath.startsWith("/")) {
					setSubmitError(t("absolutePathRequired"));
					return;
				}
				setSubmitting(true);
				setSubmitError(null);
				try {
					const project = await createRemoteProject({
						hostId,
						remotePath,
						title: title.trim() || void 0
					});
					setProjects((current) => ({
						...current,
						projects: current.projects.some((item) => item.id === project.id) ? current.projects.map((item) => item.id === project.id ? project : item) : [...current.projects, project]
					}));
					setPreviewProjectId(project.id);
					setSelectedProjectId(project.id);
					writeSelectedRemoteProjectId(project.id);
					setCreated(t("projectCreatedAndSelected"));
					setDialogMode("projects");
					setTitle("");
				} catch {
					setSubmitError(t("projectCreateFailed"));
				} finally {
					setSubmitting(false);
				}
			}
			const compactHosts = activeHosts.slice(0, 2);
			const hiddenHostCount = Math.max(0, snapshot.hosts.length - compactHosts.length);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: RemoteHostsHome_module_css_default.wrapper,
				children: [
					children,
					hero && dialogMode === null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("aside", {
						className: RemoteHostsHome_module_css_default.dashboard,
						"aria-label": t("dashboardTitle"),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
							className: RemoteHostsHome_module_css_default.dashboardHeader,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RemoteHostsHome_module_css_default.dashboardTitleGroup,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: RemoteHostsHome_module_css_default.remoteGlyph,
									"aria-hidden": "true",
									children: "⌁"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
									className: RemoteHostsHome_module_css_default.dashboardTitle,
									children: t("dashboardTitle")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.dashboardSummary,
									children: t("dashboardSummary", {
										online: onlineHosts.length,
										total: snapshot.hosts.length
									})
								})] })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								variant: "ghost",
								size: "sm",
								onClick: () => {
									openProjects();
								},
								children: t("remoteProjects")
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsHome_module_css_default.dashboardBody,
							children: [
								snapshot.status === "loading" && snapshot.hosts.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.dashboardMessage,
									children: t("loading")
								}) : snapshot.hosts.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.dashboardMessage,
									children: t("dashboardEmpty")
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: RemoteHostsHome_module_css_default.hostList,
									children: compactHosts.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: RemoteHostsHome_module_css_default.hostRow,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
												state: host.state === "online" ? "done" : "idle",
												size: 8
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: RemoteHostsHome_module_css_default.hostLabel,
												children: host.label
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												className: RemoteHostsHome_module_css_default.hostPlatform,
												children: [
													host.os,
													"/",
													host.arch
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: RemoteHostsHome_module_css_default.stateLabel,
												children: t(host.state)
											})
										]
									}, host.id))
								}),
								selectedProject && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									className: RemoteHostsHome_module_css_default.selectedProject,
									type: "button",
									onClick: () => {
										openProjects(selectedProject.id);
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: RemoteHostsHome_module_css_default.selectedProjectCopy,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: RemoteHostsHome_module_css_default.selectedEyebrow,
												children: t("selectedRemoteProject")
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: selectedProject.title }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: selectedProject.remotePath })
										]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tag, {
										tone: stateTone(selectedProject.connectionState),
										children: t(selectedProject.connectionState)
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("footer", {
									className: RemoteHostsHome_module_css_default.dashboardFooter,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											className: RemoteHostsHome_module_css_default.projectCountButton,
											type: "button",
											onClick: () => {
												openProjects();
											},
											children: projectsError ? t("projectsLoadFailedShort") : t("remoteProjectCount", { count: projects.projects.length })
										}),
										hiddenHostCount > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("moreHosts", { count: hiddenHostCount }) }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "outline",
											size: "sm",
											onClick: openCreate,
											children: t("newProject")
										})
									]
								})
							]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
						open: dialogMode === "projects",
						title: t("remoteProjects"),
						description: t("remoteProjectsDescription"),
						closeLabel: t("close"),
						className: RemoteHostsHome_module_css_default.projectModal,
						contentClassName: RemoteHostsHome_module_css_default.projectModalContent,
						onClose: () => {
							setDialogMode(null);
						},
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsHome_module_css_default.projectBrowser,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RemoteHostsHome_module_css_default.projectListPane,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: RemoteHostsHome_module_css_default.projectListHeader,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: RemoteHostsHome_module_css_default.paneLabel,
											children: t("existingRemoteProjects")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "ghost",
											size: "sm",
											onClick: openCreate,
											children: t("newProject")
										})]
									}),
									projectsError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: RemoteHostsHome_module_css_default.formError,
										children: t("projectsLoadFailed")
									}),
									projects.projects.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: RemoteHostsHome_module_css_default.projectEmpty,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("noRemoteProjects") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "outline",
											size: "sm",
											onClick: openCreate,
											children: t("createRemoteProject")
										})]
									}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: RemoteHostsHome_module_css_default.projectRows,
										role: "listbox",
										"aria-label": t("existingRemoteProjects"),
										children: projects.projects.map((project) => {
											const host = hostById.get(project.hostId);
											const isPreview = project.id === previewProject?.id;
											const isSelected = project.id === selectedProjectId;
											return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
												type: "button",
												role: "option",
												"aria-selected": isPreview,
												className: RemoteHostsHome_module_css_default.projectRow,
												"data-active": isPreview || void 0,
												onClick: () => {
													setPreviewProjectId(project.id);
												},
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
													className: RemoteHostsHome_module_css_default.projectRowMain,
													children: [
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: project.title }),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: host?.label ?? shortId(project.hostId) }),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: project.remotePath })
													]
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
													className: RemoteHostsHome_module_css_default.projectRowMeta,
													children: [isSelected && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: RemoteHostsHome_module_css_default.selectedMark,
														children: t("selected")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tag, {
														tone: stateTone(project.connectionState),
														children: t(project.connectionState)
													})]
												})]
											}, project.id);
										})
									})
								]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RemoteHostsHome_module_css_default.projectDetail,
								children: [created && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.formSuccess,
									children: created
								}), previewProject ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: RemoteHostsHome_module_css_default.projectDetailHeading,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: RemoteHostsHome_module_css_default.detailEyebrow,
											children: t("remoteProject")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: previewProject.title })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tag, {
											tone: stateTone(previewProject.connectionState),
											children: t(previewProject.connectionState)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
										className: RemoteHostsHome_module_css_default.projectFacts,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("remoteHost") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: hostById.get(previewProject.hostId)?.label ?? shortId(previewProject.hostId) })] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("remoteDirectory") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: previewProject.remotePath }) })] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("projectId") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: previewProject.id }) })] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("createdAt") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: new Intl.DateTimeFormat(t("time.locale"), {
												dateStyle: "medium",
												timeStyle: "short"
											}).format(new Date(previewProject.createdAt)) })] })
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: RemoteHostsHome_module_css_default.projectNotice,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: t("remoteProjectScopeTitle") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("remoteProjectScope") })]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: RemoteHostsHome_module_css_default.projectActions,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "ghost",
											onClick: () => {
												setDialogMode(null);
											},
											children: t("cancel")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "primary",
											onClick: () => {
												selectProject(previewProject);
											},
											disabled: previewProject.id === selectedProjectId,
											children: previewProject.id === selectedProjectId ? t("selected") : t("selectRemoteProject")
										})]
									})
								] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: RemoteHostsHome_module_css_default.detailEmpty,
									children: t("chooseRemoteProject")
								})]
							})]
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
						open: dialogMode === "create",
						title: t("newProject"),
						description: t("newProjectDescription"),
						closeLabel: t("close"),
						className: RemoteHostsHome_module_css_default.createModal,
						onClose: () => {
							if (!submitting) {
								setLocalPickerOpen(false);
								setDialogMode(null);
							}
						},
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsHome_module_css_default.locationTabs,
							role: "tablist",
							"aria-label": t("projectLocation"),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								role: "tab",
								"aria-selected": locationMode === "local",
								"data-active": locationMode === "local" || void 0,
								onClick: () => {
									setLocationMode("local");
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("local") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: t("localTabHint") })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								role: "tab",
								"aria-selected": locationMode === "remote",
								"data-active": locationMode === "remote" || void 0,
								onClick: () => {
									setLocationMode("remote");
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remote") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: t("remoteTabHint") })]
							})]
						}), locationMode === "local" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsHome_module_css_default.localPanel,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("localDescription") }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
									ref: localAnchor,
									variant: "primary",
									onClick: () => {
										setLocalPickerOpen(true);
									},
									children: t("chooseLocal")
								}),
								renderFactorySlot("workspace.picker", {
									open: localPickerOpen,
									anchorRef: localAnchor,
									onPick: (workspaceId) => {
										setLocalPickerOpen(false);
										setDialogMode(null);
										openLocalWorkspace(workspaceId);
									},
									onClose: () => {
										setLocalPickerOpen(false);
									}
								})
							]
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RemoteHostsHome_module_css_default.remoteForm,
							children: [
								projects.projects.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									className: RemoteHostsHome_module_css_default.existingProjectsLink,
									type: "button",
									onClick: () => {
										openProjects();
									},
									children: t("browseExistingProjects", { count: projects.projects.length })
								}),
								projectsError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.formError,
									children: t("projectsLoadFailed")
								}),
								onlineHosts.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.formError,
									children: t("noOnlineHosts")
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
										className: RemoteHostsHome_module_css_default.field,
										htmlFor: "remote-project-host",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remoteHost") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
											id: "remote-project-host",
											value: hostId,
											onChange: (event) => {
												setHostId(event.currentTarget.value);
											},
											disabled: submitting,
											children: onlineHosts.map((host) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("option", {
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
										htmlFor: "remote-project-path",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("remoteDirectory") }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
												id: "remote-project-path",
												value: remotePath,
												onChange: (event) => {
													setRemotePath(event.currentTarget.value);
												},
												placeholder: projects.remoteRoots[0] ? `${projects.remoteRoots[0]}/my-project` : "/absolute/path",
												disabled: submitting
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
												className: RemoteHostsHome_module_css_default.fieldHint,
												children: projects.remoteRoots.length > 0 ? t("remoteRoots", { roots: projects.remoteRoots.join(", ") }) : t("remoteRootsUnavailable")
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
										className: RemoteHostsHome_module_css_default.field,
										htmlFor: "remote-project-title",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("projectName") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
											id: "remote-project-title",
											value: title,
											onChange: (event) => {
												setTitle(event.currentTarget.value);
											},
											placeholder: t("projectNameOptional"),
											disabled: submitting
										})]
									})
								] }),
								submitError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: RemoteHostsHome_module_css_default.formError,
									children: submitError
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: RemoteHostsHome_module_css_default.modalActions,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "ghost",
										onClick: () => {
											setDialogMode(null);
										},
										disabled: submitting,
										children: t("cancel")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "primary",
										onClick: () => {
											submitRemoteProject();
										},
										disabled: submitting || onlineHosts.length === 0,
										children: submitting ? t("creating") : t("createProject")
									})]
								})
							]
						})]
					})
				]
			});
		}
		// \0dsh-remote-hub-css:/var/tmp/dsh-remote-hub/src/client/RemoteHostsSection.module.css.mjs
		const css = ".rk_XCq_section{min-width:0;color:var(--dsw-alias-label-primary);flex-direction:column;gap:12px;padding:6px 0;display:flex;container-type:inline-size}.rk_XCq_header,.rk_XCq_cardHeader,.rk_XCq_identity,.rk_XCq_error{align-items:center;min-width:0;display:flex}.rk_XCq_header{justify-content:space-between;align-items:flex-start;gap:14px}.rk_XCq_heading{flex-direction:column;flex:1;gap:3px;min-width:0;display:flex}.rk_XCq_title{margin:0;font-size:15px;font-weight:600;line-height:22px}.rk_XCq_description,.rk_XCq_summary,.rk_XCq_hostSummary{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;margin:0;font-size:12px;line-height:18px}.rk_XCq_summary{color:var(--dsw-alias-label-tertiary)}.rk_XCq_error{border:.5px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-lg);color:var(--dsw-alias-state-error-primary);justify-content:space-between;gap:12px;padding:9px 11px;font-size:12px;line-height:18px}.rk_XCq_hosts{grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:9px;min-width:0;display:grid}.rk_XCq_card{border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);flex-direction:column;gap:9px;min-width:0;padding:12px;display:flex}.rk_XCq_card[data-state=online]{box-shadow:inset 2px 0 0 var(--dsw-alias-state-success-primary)}.rk_XCq_card[data-state=revoked]{background:color-mix(in srgb, var(--dsw-alias-settings-card-fill) 88%, transparent)}.rk_XCq_cardHeader{justify-content:space-between;gap:10px}.rk_XCq_identity{flex:1;gap:9px}.rk_XCq_identityText{flex-direction:column;min-width:0;display:flex}.rk_XCq_hostLabel{text-overflow:ellipsis;white-space:nowrap;margin:0;font-size:13px;font-weight:600;line-height:19px;overflow:hidden}.rk_XCq_hostState,.rk_XCq_capabilitiesLabel,.rk_XCq_muted{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}.rk_XCq_generation{flex:none}.rk_XCq_hostSummary{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.rk_XCq_details{grid-template-columns:max-content minmax(0,1fr);gap:4px 10px;min-width:0;margin:0;font-size:12px;line-height:18px;display:grid}.rk_XCq_details dt{color:var(--dsw-alias-label-tertiary)}.rk_XCq_details dd{overflow-wrap:anywhere;min-width:0;color:var(--dsw-alias-label-secondary);margin:0}.rk_XCq_details code{color:inherit;font-family:var(--dsw-font-mono,ui-monospace, SFMono-Regular, Menlo, monospace);word-break:break-all;font-size:11px}.rk_XCq_technicalDetails,.rk_XCq_revokedGroup{min-width:0}.rk_XCq_technicalDetails>summary,.rk_XCq_revokedGroup>summary{width:max-content;max-width:100%;color:var(--dsw-alias-label-tertiary);cursor:pointer;user-select:none;font-size:11px;line-height:17px}.rk_XCq_technicalDetails[open]>summary{margin-bottom:8px}.rk_XCq_capabilities{flex-direction:column;gap:5px;min-width:0;margin-top:8px;display:flex}.rk_XCq_tags{flex-wrap:wrap;gap:5px;min-width:0;display:flex}.rk_XCq_tag{white-space:normal;overflow-wrap:anywhere;max-width:100%}.rk_XCq_revokedGroup{padding-top:1px}.rk_XCq_revokedGroup>summary{margin-bottom:8px;font-size:12px}.rk_XCq_revokedGroup:not([open])>summary{margin-bottom:0}.rk_XCq_empty{border:.5px dashed var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);color:var(--dsw-alias-label-tertiary);text-align:center;padding:24px 14px;font-size:12px;line-height:18px}.rk_XCq_skeleton{min-height:128px}.rk_XCq_skeletonTitle,.rk_XCq_skeletonLine,.rk_XCq_skeletonShort{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-skeleton)}.rk_XCq_skeletonTitle{width:42%;height:16px}.rk_XCq_skeletonLine{width:100%;height:10px}.rk_XCq_skeletonShort{width:64%;height:10px}@container (width<=420px){.rk_XCq_header,.rk_XCq_error{flex-direction:column;align-items:stretch}.rk_XCq_header button,.rk_XCq_error button{align-self:flex-start}}";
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
			"hostSummary": "rk_XCq_hostSummary",
			"identity": "rk_XCq_identity",
			"identityText": "rk_XCq_identityText",
			"muted": "rk_XCq_muted",
			"revokedGroup": "rk_XCq_revokedGroup",
			"section": "rk_XCq_section",
			"skeleton": "rk_XCq_skeleton",
			"skeletonLine": "rk_XCq_skeletonLine",
			"skeletonShort": "rk_XCq_skeletonShort",
			"skeletonTitle": "rk_XCq_skeletonTitle",
			"summary": "rk_XCq_summary",
			"tag": "rk_XCq_tag",
			"tags": "rk_XCq_tags",
			"technicalDetails": "rk_XCq_technicalDetails",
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
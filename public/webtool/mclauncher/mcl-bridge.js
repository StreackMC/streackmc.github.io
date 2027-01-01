/*
 * Streack Minecraft Launcher
 * Copyright (C) 2027 StreackMC contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * @file mcl-bridge.js
 * WebView 与 Fold Craft Launcher（FCL）之间的桥接层（页面侧）。
 *
 * 该文件由 WebContainerActivity 通过 `WebViewCompat.addDocumentStartJavaScript`
 * 在 DOM 解析之前注入（低版本 WebView 降级为 `onPageStarted` 注入）。
 * 注入顺序为：
 *   1. 原生 prelude 检查 `window.streack` 是否为空普通对象 `{}`，不是则重置为 `{}`；
 *   2. 本文件定义 {@link MinecraftLauncherCall} 并设置
 *      `window.streack.mcl = Object.freeze(new MinecraftLauncherCall(__streackNative))`。
 *
 * 页面上只需使用 `window.streack.mcl`，不要直接访问原生对象 `window.__streackNative`。
 * 所有会改变 FCL 状态或读取 FCL 数据的方法在 FCL 未初始化时会**同步抛出**
 * {@link IllegalStateError}（`extends Error`），避免逻辑误调；只有
 * {@link MinecraftLauncherCall#getFCLInitState}、版本查询与
 * {@link MinecraftLauncherCall#requestFCLInit} 允许在未初始化状态下调用。
 */

(function () {
    'use strict';

    // 已注入过（例如页面自行又引入了本脚本）则不重复覆盖已冻结的桥接对象
    if (window.streack && window.streack.mcl) {
        return;
    }

    var nativeBridge = window.__streackNative || null;
    var pendingCallbacks = new Map();
    var callbackSequence = 0;

    /**
     * 表示 FCL 尚未完成初始化时误调了受保护接口。
     * 与原生侧 `BridgeException(code="ILLEGAL_STATE", errorName="IllegalStateError")` 对应。
     * @class IllegalStateError
     * @extends Error
     */
    class IllegalStateError extends Error {
        /**
         * @param {string} message 错误描述
         */
        constructor(message) {
            super(message);
            this.name = 'IllegalStateError';
            if (typeof Object.setPrototypeOf === 'function') {
                Object.setPrototypeOf(this, IllegalStateError.prototype);
            }
        }
    }

    /**
     * @typedef {Object} InitializationState
     * @property {boolean} initialized 是否已完成初始化
     * @property {'uninitialized'|'initializing'|'waiting_permission'|'initialized'|'failed'} state 状态枚举
     * @property {string|null} stage 当前阶段（如 paths / runtimes:java17 / managers / config / ready / failed）
     * @property {number} progress 进度 0~1
     * @property {string|null} error 失败原因（仅 failed 时非空）
     * @property {number} updatedAt 最近状态更新时间（毫秒时间戳）
     */

    /**
     * @typedef {Object} LibraryStatus
     * @property {string} id 组件 id（lwjgl / caciocavallo / caciocavallo17 / java8 / java17 / java21 / java25 / jna）
     * @property {string} name 展示名称
     * @property {string} bundledVersion APK 内置版本标识
     * @property {string|null} installedVersion 本机已安装版本标识，未安装为 null
     * @property {'installed'|'outdated'|'missing'} status 安装状态
     * @property {string} path 本机安装目录
     */

    /**
     * @typedef {Object} InstanceSummary
     * @property {string} id 实例 id（版本名）
     * @property {string} profile 所属配置（游戏目录配置）名称
     * @property {string|null} gameVersion 解析出的 Minecraft 版本号
     * @property {string[]} loaders 检测到的模组加载器 patch id 列表
     * @property {string} versionFolder 实例版本目录绝对路径
     * @property {string} runDirectory 实例运行目录绝对路径（隔离时为版本目录）
     * @property {boolean} selected 是否为当前选中实例
     * @property {boolean} isSelectedProfile 是否属于当前选中的 profile
     */

    /**
     * @typedef {Object} InstanceOptions
     * @property {string} [profile] 指定 profile 名称；缺省时优先当前选中 profile，再遍历全部 profile
     */

    /**
     * @typedef {Object} LaunchOptions
     * @property {string} [profile] 指定 profile 名称
     * @property {string} [accountUuid] 启动前选择指定 UUID 的账户；缺省使用当前选中账户
     * @property {number} [maxMemory] 本次启动覆盖的最大内存（MB）
     * @property {number|null} [minMemory] 本次启动覆盖的最小内存（MB），null 表示清除
     * @property {string} [java] 本次启动覆盖的 Java 版本名
     * @property {string} [javaArgs] 本次启动覆盖的自定义 JVM 参数
     * @property {string} [minecraftArgs] 本次启动覆盖的自定义游戏参数
     */

    /**
     * @typedef {Object} LaunchRequestResult
     * @property {boolean} requested 是否已向 FCL 主界面发出启动请求
     * @property {string} instanceId 实例 id
     * @property {string} versionId 版本 id
     * @property {string} profile profile 名称
     * @property {string} accountUuid 使用的账户 UUID
     */

    /**
     * @typedef {Object} InstanceInfo
     * @property {string} id 实例 id
     * @property {string} profile 所属 profile
     * @property {string|null} gameVersion Minecraft 版本号
     * @property {string[]} loaders 模组加载器列表
     * @property {string} versionFolder 版本目录绝对路径
     * @property {string} runDirectory 运行目录绝对路径
     * @property {string} gameDirectory 游戏目录绝对路径
     * @property {boolean} selected 是否当前选中实例
     * @property {boolean} modpack 是否整合包安装的实例
     * @property {Object} setting 生效的版本设置快照
     * @property {boolean} setting.usesGlobal 是否使用全局设置
     * @property {boolean} setting.isolateGameDir 是否隔离游戏目录
     * @property {boolean} setting.autoMemory 是否自动内存
     * @property {string} setting.java Java 版本名
     * @property {number} setting.maxMemory 最大内存（MB）
     * @property {number|null} setting.minMemory 最小内存（MB）
     * @property {string} setting.javaArgs 自定义 JVM 参数
     * @property {string} setting.minecraftArgs 自定义游戏参数
     * @property {string} setting.renderer 渲染器 id
     * @property {string} setting.graphicsBackend 图形后端
     */

    /**
     * @typedef {Object} InstallModpackOptions
     * @property {string} [profile] 安装目标 profile，缺省为当前选中 profile
     * @property {string} [name] 指定实例名称，缺省使用整合包 manifest 的 name
     */

    /**
     * @typedef {Object} InstallModpackResult
     * @property {string} versionId 安装后的实例 id
     * @property {string} profile 安装到的 profile
     * @property {string} name 实例展示名
     * @property {boolean} manuallyCreated 是否为无 manifest 的手动整合包
     * @property {string} url 整合包来源 URL
     */

    /**
     * @typedef {Object} RemoveInstanceResult
     * @property {boolean} removed 是否移除成功
     * @property {string} instanceId 被移除的实例 id
     * @property {string} profile 所属 profile
     */

    /**
     * @param {string} name 错误类名
     * @param {string} message 错误信息
     * @param {string} [code] 错误码
     * @returns {Error} 构造出的错误对象
     */
    function makeError(name, message, code) {
        var error = name === 'IllegalStateError' ? new IllegalStateError(message) : new Error(message);
        if (name && name !== 'Error' && name !== 'IllegalStateError') {
            error.name = name;
        }
        if (code) {
            error.code = code;
        }
        return error;
    }

    /**
     * 将原生返回的错误描述转换为 JS Error（IllegalStateError 会被还原为对应子类）。
     * @param {{code?:string,name?:string,message?:string}|null|undefined} detail 错误描述
     * @returns {Error} JS 错误对象
     */
    function toJsError(detail) {
        var info = detail || {};
        return makeError(
            info.name || 'Error',
            info.message || 'Native bridge call failed',
            info.code
        );
    }

    /**
     * 解析原生返回的 JSON 信封。
     * @param {string|Object} raw 原生返回的 JSON 字符串或已解析对象
     * @returns {{ok:boolean,data?:*,error?:Object}} 信封对象
     */
    function parseEnvelope(raw) {
        if (typeof raw === 'string') {
            return JSON.parse(raw);
        }
        return raw;
    }

    /**
     * 序列化 options 为原生侧接受的 JSON 字符串。
     * @param {Object|string|null|undefined} options 调用参数
     * @returns {string} JSON 字符串
     */
    function serializeOptions(options) {
        if (options === null || options === undefined) {
            return '{}';
        }
        if (typeof options === 'string') {
            return options;
        }
        return JSON.stringify(options);
    }

    /**
     * @param {Object} entry 待回调条目
     * @param {string} callbackId 回调 id
     * @param {string|Object} envelopeJson 原生信封
     */
    function settlePending(entry, callbackId, envelopeJson) {
        pendingCallbacks.delete(callbackId);
        var envelope;
        try {
            envelope = parseEnvelope(envelopeJson);
        } catch (e) {
            entry.reject(makeError('Error', '无法解析原生回调数据: ' + e.message));
            return;
        }
        if (envelope && envelope.ok) {
            entry.resolve(envelope.data);
        } else {
            entry.reject(toJsError(envelope && envelope.error));
        }
    }

    /**
     * 原生异步回调入口：由 WebContainerActivity 通过 evaluateJavascript 调用。
     * @private
     * @param {string} callbackId 回调 id
     * @param {string} envelopeJson 原生 JSON 信封字符串
     */
    window.__streackNativeCallback = function (callbackId, envelopeJson) {
        var entry = pendingCallbacks.get(callbackId);
        if (!entry) {
            return;
        }
        settlePending(entry, callbackId, envelopeJson);
    };

    /**
     * WebView 与 FCL 之间的桥接类（页面侧“伪类”）。
     * 实例以 `Object.freeze` 冻结后挂载到 `window.streack.mcl`，类原型同样冻结，
     * 页面无法篡改桥接行为。
     *
     * 所有受保护方法在 `getFCLInitState().initialized === false` 时会同步抛出
     * {@link IllegalStateError}；请先调用 {@link MinecraftLauncherCall#requestFCLInit}
     * 并等待其返回的 Promise 完成后，再调用其他接口。
     *
     * @class MinecraftLauncherCall
     */
    class MinecraftLauncherCall {
        /**
         * @param {Object|null} native 原生 `__streackNative` 对象
         */
        constructor(native) {
            /**
             * 原生桥接对象（内部使用，不暴露为可枚举属性）
             * @private
             */
            Object.defineProperty(this, '_native', {
                value: native,
                enumerable: false,
                writable: false,
                configurable: false
            });
        }

        /**
         * 同步调用原生方法并拆解统一 JSON 信封。
         * @private
         * @param {string} method 原生方法名
         * @param {Array<*>} args 原生参数
         * @returns {*} 信封中的 data
         */
        _call(method, args) {
            if (!this._native || typeof this._native[method] !== 'function') {
                throw makeError('Error', '原生桥接不可用: ' + method, 'BRIDGE_UNAVAILABLE');
            }
            var raw;
            try {
                raw = this._native[method].apply(this._native, args);
            } catch (e) {
                throw makeError('Error', (e && e.message) ? e.message : String(e), 'BRIDGE_CALL_FAILED');
            }
            var envelope = parseEnvelope(raw);
            if (!envelope || !envelope.ok) {
                throw toJsError(envelope && envelope.error);
            }
            return envelope.data;
        }

        /**
         * 异步调用原生方法；先执行初始化守卫（同步抛错），再返回 Promise。
         * @private
         * @param {string} method 原生方法名
         * @param {string|null} guardMethod 守卫使用的展示名，null 表示不做初始化校验
         * @param {Array<*>} args 原生参数（callbackId 会自动追加在末尾）
         * @returns {Promise<*>} 原生回调结果的 Promise
         */
        _callAsync(method, guardMethod, args) {
            if (guardMethod) {
                this._requireInitialized(guardMethod);
            }
            var self = this;
            return new Promise(function (resolve, reject) {
                if (!self._native || typeof self._native[method] !== 'function') {
                    reject(makeError('Error', '原生桥接不可用: ' + method, 'BRIDGE_UNAVAILABLE'));
                    return;
                }
                var callbackId = 'mcl_cb_' + (++callbackSequence) + '_' + Date.now();
                pendingCallbacks.set(callbackId, { resolve: resolve, reject: reject });
                var raw;
                try {
                    raw = self._native[method].apply(self._native, args.concat([callbackId]));
                } catch (e) {
                    pendingCallbacks.delete(callbackId);
                    reject(makeError('Error', (e && e.message) ? e.message : String(e), 'BRIDGE_CALL_FAILED'));
                    return;
                }
                var envelope;
                try {
                    envelope = parseEnvelope(raw);
                } catch (e) {
                    pendingCallbacks.delete(callbackId);
                    reject(makeError('Error', '无法解析原生返回数据: ' + e.message));
                    return;
                }
                if (!envelope || !envelope.ok) {
                    pendingCallbacks.delete(callbackId);
                    reject(toJsError(envelope && envelope.error));
                }
            });
        }

        /**
         * 初始化守卫：未初始化时同步抛出 IllegalStateError。
         * @private
         * @param {string} method 调用方方法名
         */
        _requireInitialized(method) {
            var state = this.getFCLInitState();
            if (!state || !state.initialized) {
                throw new IllegalStateError(
                    'MinecraftLauncherCall.' + method + '() 需要 FCL 已初始化（当前状态: ' +
                    ((state && state.state) || 'unknown') +
                    '）。请先调用 requestFCLInit() 并等待其完成。'
                );
            }
        }

        /**
         * 获取 FCL 内核（Fold Craft Launcher 上游）版本名。
         * 不要求已完成初始化。
         * @returns {string} FCL 版本名，如 "1.3.5.5"
         */
        getFCLKernelVersion() {
            return this._call('getFCLKernelVersion', []);
        }

        /**
         * 获取本项目（Streack Minecraft Launcher fork）版本号。
         * 不要求已完成初始化。
         * @returns {string} 本项目版本号
         */
        getProjectVersion() {
            return this._call('getProjectVersion', []);
        }

        /**
         * 读取 FCL 初始化状态。不要求已完成初始化，也不会抛出 IllegalStateError。
         * @returns {InitializationState} 当前初始化状态快照
         */
        getFCLInitState() {
            return this._call('getFCLInitState', []);
        }

        /**
         * 读取各运行库（LWJGL、Caciocavallo、JRE、JNA）的版本与安装状态。
         * 不要求已完成初始化。
         * @returns {LibraryStatus[]} 运行库状态列表
         */
        getLibraryVersions() {
            return this._call('getLibraryVersions', []);
        }

        /**
         * 请求 FCL 执行原版初始化流程（路径/日志准备、释放运行库资源、初始化管理器与配置）。
         * 这是未初始化时唯一应主动调用的动作接口；初始化中重复调用会复用同一次流程。
         * 若缺少存储权限，原生侧会弹出系统授权页，授权返回后继续。
         * @returns {Promise<InitializationState>} 初始化完成时 resolve 最终状态；失败时 reject Error
         */
        requestFCLInit() {
            return this._callAsync('requestFCLInit', null, []);
        }

        /**
         * 获取实例列表（遍历所有 profile；未加载的仓库会同步刷新一次）。
         * @returns {InstanceSummary[]} 实例摘要列表
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        getInstances() {
            this._requireInitialized('getInstances');
            return this._call('getInstances', []);
        }

        /**
         * 请求从指定 URL 下载并安装整合包到当前（或指定）profile。
         * 下载、解析 manifest、执行安装任务均在后台完成，Promise 在安装成功或失败后 settle。
         * @param {string} url 整合包直链（http/https，zip/mrpack 等 FCL 支持的格式）
         * @param {InstallModpackOptions} [options] 可选安装参数
         * @returns {Promise<InstallModpackResult>} 安装结果
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        installModpackFromUrl(url, options) {
            this._requireInitialized('installModpackFromUrl');
            return this._callAsync('installModpackFromUrl', null, [String(url), serializeOptions(options)]);
        }

        /**
         * 请求跳转到 FCL 的账户管理页。
         * @returns {void}
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        openAccountManager() {
            this._call('openAccountManager', []);
        }

        /**
         * 请求跳转到指定实例的设置页（ManageUI 的“游戏设置”页签）。
         * @param {string} instanceId 实例 id
         * @param {InstanceOptions} [options] 可选 profile 指定
         * @returns {void}
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        openInstanceSettings(instanceId, options) {
            this._call('openInstanceSettings', [String(instanceId), serializeOptions(options)]);
        }

        /**
         * 请求跳转到 FCL 的全局设置页（SettingUI 的“全局游戏设置”页签）。
         * @returns {void}
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        openGlobalSettings() {
            this._call('openGlobalSettings', []);
        }

        /**
         * 请求跳转到 FCL 原版默认首页（主界面 MainUI）。
         * @returns {void}
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        openHome() {
            this._call('openHome', []);
        }

        /**
         * 请求以指定参数启动指定实例（切换到 FCL 主界面并触发启动流程）。
         * 若既未传 `accountUuid` 也没有当前选中账户会抛出 `ACCOUNT_REQUIRED` 错误。
         * @param {string} instanceId 实例 id
         * @param {LaunchOptions} [options] 启动参数（profile、账户、内存、Java/游戏参数覆盖等）
         * @returns {LaunchRequestResult} 启动请求派发结果
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        launchInstance(instanceId, options) {
            this._requireInitialized('launchInstance');
            return this._call('launchInstance', [String(instanceId), serializeOptions(options)]);
        }

        /**
         * 请求用 FCL 内置文件管理器浏览指定目录（缺省为共享游戏目录）。
         * @param {string} [path] 目录绝对路径；不存在时回退到父目录/共享目录
         * @returns {void}
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        openFileBrowser(path) {
            this._call('openFileBrowser', [path === null || path === undefined ? '' : String(path)]);
        }

        /**
         * 获取指定实例的详细信息（版本、加载器、目录、整合包标记、设置快照）。
         * @param {string} instanceId 实例 id
         * @param {InstanceOptions} [options] 可选 profile 指定
         * @returns {InstanceInfo} 实例详情
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        getInstanceInfo(instanceId, options) {
            this._requireInitialized('getInstanceInfo');
            return this._call('getInstanceInfo', [String(instanceId), serializeOptions(options)]);
        }

        /**
         * 获取指定实例的实例文件夹位置（版本目录绝对路径）。
         * @param {string} instanceId 实例 id
         * @param {InstanceOptions} [options] 可选 profile 指定
         * @returns {string} 实例文件夹绝对路径
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        getInstanceFolder(instanceId, options) {
            this._requireInitialized('getInstanceFolder');
            return this._call('getInstanceFolder', [String(instanceId), serializeOptions(options)]);
        }

        /**
         * 请求移除指定实例及其版本文件夹内全部文件（后台执行，完成后 settle）。
         * @param {string} instanceId 实例 id
         * @param {InstanceOptions} [options] 可选 profile 指定
         * @returns {Promise<RemoveInstanceResult>} 移除结果
         * @throws {IllegalStateError} FCL 未初始化时同步抛出
         */
        removeInstance(instanceId, options) {
            this._requireInitialized('removeInstance');
            return this._callAsync('removeInstance', null, [String(instanceId), serializeOptions(options)]);
        }
    }

    // 冻结原型与实例，形成不可篡改的“伪类”桥接层
    Object.freeze(MinecraftLauncherCall.prototype);

    if (!window.streack || typeof window.streack !== 'object' || Array.isArray(window.streack)) {
        window.streack = {};
    }
    Object.defineProperty(window.streack, 'mcl', {
        value: Object.freeze(new MinecraftLauncherCall(nativeBridge)),
        enumerable: true,
        writable: false,
        configurable: false
    });
})();

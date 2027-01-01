/*
 * Streack Minecraft Launcher - demo page logic (GPLv3)
 * 演示如何调用 window.streack.mcl（MinecraftLauncherCall）。
 */

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const logEl = $('log');

  function log(level, ...args) {
    const time = new Date().toLocaleTimeString();
    const text = args.map((item) => {
      if (typeof item === 'string') return item;
      try {
        return JSON.stringify(item, null, 2);
      } catch (e) {
        return String(item);
      }
    }).join(' ');
    logEl.textContent += `[${time}] [${level}] ${text}\n`;
    logEl.scrollTop = logEl.scrollHeight;
  }

  function describeError(error) {
    if (!error) return 'Unknown error';
    const code = error.code ? ` (${error.code})` : '';
    return `${error.name || 'Error'}${code}: ${error.message || String(error)}`;
  }

  const mcl = (window.streack && window.streack.mcl) || null;

  function requireBridge() {
    if (!mcl) {
      const error = new Error('window.streack.mcl 不可用：页面必须运行在 Streack WebView 容器中');
      error.name = 'BridgeUnavailableError';
      throw error;
    }
    return mcl;
  }

  function updateVersionLine() {
    try {
      const bridge = requireBridge();
      $('version-line').textContent =
        `FCL 内核版本: ${bridge.getFCLKernelVersion()} · 本项目版本: ${bridge.getProjectVersion()}`;
    } catch (error) {
      $('version-line').textContent = describeError(error);
    }
  }

  function renderInitState(state) {
    const badge = $('init-badge');
    const progress = $('init-progress');
    const detail = $('init-detail');
    const requestButton = $('btn-request-init');
    if (!state) return;
    badge.className = 'badge';
    badge.textContent = state.state;
    if (state.initialized) {
      badge.classList.add('ok');
      badge.textContent = '已初始化';
    } else if (state.state === 'failed') {
      badge.classList.add('err');
      badge.textContent = '初始化失败';
    } else if (state.state === 'initializing' || state.state === 'waiting_permission') {
      badge.classList.add('warn');
      badge.textContent = state.state === 'waiting_permission' ? '等待授权' : '初始化中';
    }
    progress.style.width = `${Math.round((state.progress || 0) * 100)}%`;
    detail.textContent = state.error
      ? `错误：${state.error}`
      : `阶段：${state.stage || '-'} · 进度 ${Math.round((state.progress || 0) * 100)}%`;
    requestButton.disabled = state.initialized || state.state === 'initializing' || state.state === 'waiting_permission';
    requestButton.textContent = state.initialized ? '已完成初始化' : '请求初始化 FCL';
  }

  function refreshInitState() {
    try {
      const state = requireBridge().getFCLInitState();
      renderInitState(state);
      return state;
    } catch (error) {
      log('ERR', '读取初始化状态失败', describeError(error));
      return null;
    }
  }

  function pollInitState() {
    let timer = null;
    const tick = () => {
      const state = refreshInitState();
      if (!state || state.state === 'initializing' || state.state === 'waiting_permission') {
        timer = setTimeout(tick, 400);
      } else {
        clearTimeout(timer);
      }
    };
    tick();
  }

  function requestInit() {
    try {
      const bridge = requireBridge();
      log('INFO', '调用 requestFCLInit()…');
      pollInitState();
      bridge.requestFCLInit()
        .then((state) => {
          renderInitState(state);
          log('OK', 'FCL 初始化完成', state);
        })
        .catch((error) => {
          log('ERR', 'FCL 初始化失败', describeError(error));
          refreshInitState();
        });
    } catch (error) {
      log('ERR', describeError(error));
    }
  }

  function showLibraries() {
    try {
      const libs = requireBridge().getLibraryVersions();
      const output = $('libs-output');
      output.classList.remove('hidden');
      output.textContent = JSON.stringify(libs, null, 2);
      log('OK', '运行库状态', libs);
    } catch (error) {
      log('ERR', '获取运行库状态失败', describeError(error));
    }
  }

  function refreshInstances() {
    try {
      const instances = requireBridge().getInstances();
      const container = $('instances');
      container.innerHTML = '';
      if (!instances.length) {
        container.innerHTML = '<p class="hint">当前没有任何实例，可先通过 FCL 下载/安装游戏或从 URL 安装整合包。</p>';
        log('INFO', '实例列表为空');
        return;
      }
      log('OK', `获取到 ${instances.length} 个实例`, instances);
      instances.forEach((instance) => {
        const card = document.createElement('div');
        card.className = 'instance';

        const title = document.createElement('div');
        title.className = 'instance-title';
        const name = document.createElement('span');
        name.textContent = instance.id;
        title.appendChild(name);
        const profile = document.createElement('span');
        profile.className = 'badge';
        profile.textContent = `profile: ${instance.profile}`;
        title.appendChild(profile);
        if (instance.selected) {
          const selected = document.createElement('span');
          selected.className = 'badge ok';
          selected.textContent = '当前选中';
          title.appendChild(selected);
        }
        card.appendChild(title);

        const meta = document.createElement('div');
        meta.className = 'instance-meta';
        meta.textContent = `MC ${instance.gameVersion || '未知'} · loaders: ${
          instance.loaders && instance.loaders.length ? instance.loaders.join(', ') : 'vanilla'
        } · ${instance.versionFolder}`;
        card.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'instance-actions';
        actions.appendChild(makeButton('详情', () => {
          try {
            log('OK', `${instance.id} 详情`, requireBridge().getInstanceInfo(instance.id, { profile: instance.profile }));
          } catch (error) {
            log('ERR', describeError(error));
          }
        }));
        actions.appendChild(makeButton('文件夹位置', () => {
          try {
            const folder = requireBridge().getInstanceFolder(instance.id, { profile: instance.profile });
            log('OK', `${instance.id} 文件夹: ${folder}`);
            requireBridge().openFileBrowser(folder);
          } catch (error) {
            log('ERR', describeError(error));
          }
        }));
        actions.appendChild(makeButton('设置页', () => {
          try {
            requireBridge().openInstanceSettings(instance.id, { profile: instance.profile });
            log('INFO', `已请求打开 ${instance.id} 的实例设置页`);
          } catch (error) {
            log('ERR', describeError(error));
          }
        }));
        actions.appendChild(makeButton('启动', () => {
          try {
            const result = requireBridge().launchInstance(instance.id, { profile: instance.profile });
            log('OK', '已发出启动请求', result);
          } catch (error) {
            log('ERR', '启动失败', describeError(error));
          }
        }, 'primary'));
        actions.appendChild(makeButton('移除', () => {
          try {
            log('INFO', `请求移除实例 ${instance.id}…`);
            requireBridge().removeInstance(instance.id, { profile: instance.profile })
              .then((result) => {
                log('OK', '移除完成', result);
                refreshInstances();
              })
              .catch((error) => log('ERR', '移除失败', describeError(error)));
          } catch (error) {
            log('ERR', describeError(error));
          }
        }, 'danger'));
        card.appendChild(actions);
        container.appendChild(card);
      });
    } catch (error) {
      log('ERR', '获取实例列表失败', describeError(error));
    }
  }

  function makeButton(label, onClick, extraClass) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn small ${extraClass || ''}`.trim();
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function installModpack() {
    const url = $('modpack-url').value.trim();
    const name = $('modpack-name').value.trim();
    if (!url) {
      log('WARN', '请输入整合包 URL');
      return;
    }
    try {
      const options = name ? { name } : {};
      log('INFO', `请求从 URL 安装整合包: ${url}`);
      requireBridge().installModpackFromUrl(url, options)
        .then((result) => {
          log('OK', '整合包安装完成', result);
          refreshInstances();
        })
        .catch((error) => log('ERR', '整合包安装失败', describeError(error)));
    } catch (error) {
      log('ERR', describeError(error));
    }
  }

  function bind(id, handler) {
    const el = $(id);
    if (el) el.addEventListener('click', handler);
  }

  function setupEvents() {
    bind('btn-refresh-state', () => {
      const state = refreshInitState();
      if (state) log('INFO', '当前初始化状态', state);
    });
    bind('btn-request-init', requestInit);
    bind('btn-libs', showLibraries);
    bind('btn-instances', refreshInstances);
    bind('btn-install-modpack', installModpack);
    bind('btn-clear-log', () => { logEl.textContent = ''; });

    bind('btn-open-account', () => {
      try {
        requireBridge().openAccountManager();
        log('INFO', '已请求打开账户管理页');
      } catch (error) {
        log('ERR', describeError(error));
      }
    });
    bind('btn-open-global', () => {
      try {
        requireBridge().openGlobalSettings();
        log('INFO', '已请求打开全局设置页');
      } catch (error) {
        log('ERR', describeError(error));
      }
    });
    bind('btn-open-home', () => {
      try {
        requireBridge().openHome();
        log('INFO', '已请求打开原版默认首页');
      } catch (error) {
        log('ERR', describeError(error));
      }
    });
    bind('btn-open-files', () => {
      try {
        requireBridge().openFileBrowser();
        log('INFO', '已请求打开文件管理器');
      } catch (error) {
        log('ERR', describeError(error));
      }
    });

    window.addEventListener('online', () => log('INFO', '网络已恢复（在线）'));
    window.addEventListener('offline', () => log('WARN', '网络已断开（离线缓存模式）'));
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      log('WARN', '当前 WebView 不支持 Service Worker');
      return;
    }
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then((registration) => log('OK', 'Service Worker 已注册，scope=' + registration.scope))
      .catch((error) => log('ERR', 'Service Worker 注册失败', describeError(error)));
  }

  function init() {
    log('INFO', '页面已加载，window.streack.mcl =', mcl ? '可用' : '不可用');
    updateVersionLine();
    setupEvents();
    refreshInitState();
    registerServiceWorker();
    if (!mcl) {
      log('ERR', '未检测到原生桥接（请通过 Streack MC Launcher 打开本页面）');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

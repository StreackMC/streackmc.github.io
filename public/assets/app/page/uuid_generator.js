/**
 * Streack · UUID 生成器页面脚本
 *
 * 负责表单交互、状态切换与结果渲染；UUID 的实际生成在 Worker 中完成。
 * 依赖框架提供的 msg / CopyText（取代旧站自带的全局函数与 pmdStorage）。
 */

import { msg, CopyText } from '../frame/utils.js';

window.streack?.meta?.initby?.push?.('page/uuid_generator.js');

const $ = (id) => document.getElementById(id);

const els = {
  version: $('uuid-version-picker'),
  number: $('howmany-uuid'),
  numberNotice: $('howmany-uuid-notice'),
  format: $('uuid-format'),
  capitalize: $('isCapitalized'),
  dash: $('isDashUsed'),
  v35: {
    root: $('v3_5-conf'),
    namespace: $('uuidv3_5-namespace-custom'),
    namespaceSelect: $('uuidv3_5-namespace-select'),
    name: $('uuidv3_5-name'),
  },
  spawnBtn: $('actionBtn-spawn'),
  loading: $('actionBtn-spawn-loading'),
  copyBtn: $('actionBtn-copy'),
  downloadBtn: $('actionBtn-download'),
  clearBtn: $('actionBtn-clearAll'),
  result: {
    editor: $('result-editor'),
  },
};

const READY_TEXT = 'Ready...';
const WARN_COUNT = 100;
const MAX_COUNT = /* 认为 100 万是上限 */1000000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ace 编辑器：仅需核心脚本，纯文本模式与 textmate 主题均已内置于 ace.min.js
const ACE_VERSION = '1.36.5';
const ACE_CDN_URLS = [
  `https://cdn.staticfile.net/ace/${ACE_VERSION}/ace.min.js`,
  `https://cdn.bootcdn.net/ajax/libs/ace/${ACE_VERSION}/ace.min.js`,
  `https://cdnjs.cloudflare.com/ajax/libs/ace/${ACE_VERSION}/ace.min.js`,
];

let worker = null;
let workerReady = false;
let isProcessing = false;
let hasOutput = false;
let stillNoticeTimer = 0;

let editor = null;
let outputText = 'Initializing……';

// ============================================================
// 结果渲染（Ace 虚拟滚动，只渲染可见行）
// ============================================================

function renderOutput() {
  if (!editor) return;
  editor.session.setValue(outputText, -1);
}

function setOutput(text) {
  outputText = String(text);
  renderOutput();
}

function refreshControls() {
  els.loading.style.display = !workerReady || isProcessing ? '' : 'none';
  els.spawnBtn.disabled = !workerReady || isProcessing;
  els.copyBtn.disabled = isProcessing || !hasOutput;
  els.downloadBtn.disabled = isProcessing || !hasOutput;
  els.clearBtn.disabled = isProcessing || !hasOutput;
}

function clearOutput() {
  hasOutput = false;
  setOutput(READY_TEXT);
  refreshControls();
}

// ============================================================
// Ace 编辑器加载与初始化
// ============================================================

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`无法加载脚本：${src}`));
    };
    document.head.appendChild(script);
  });
}

async function loadAce() {
  if (window.ace && typeof window.ace.edit === 'function') return window.ace;

  let lastError = null;
  for (const url of ACE_CDN_URLS) {
    try {
      await loadScript(url);
      if (window.ace && typeof window.ace.edit === 'function') return window.ace;
      lastError = new Error(`脚本未暴露 Ace 全局对象：${url}`);
    } catch (error) {
      lastError = error;
      console.warn('[Streack.webtool.uuid/editor] 资源加载失败，尝试下一个源：', url, error);
    }
  }
  throw lastError || new Error('没有可用的 Ace 资源地址');
}

function showEditorFallback(message) {
  const container = els.result.editor;
  container.classList.add('result-editor--fallback');
  container.textContent = message;
}

function enableTouchScroll(container, instance) {
  let startY = 0;
  let startScrollTop = 0;
  let tracking = false;
  let moved = false;

  container.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) {
      tracking = false;
      return;
    }
    tracking = true;
    moved = false;
    startY = event.touches[0].clientY;
    startScrollTop = instance.session.getScrollTop();
  }, { passive: true });

  container.addEventListener('touchmove', (event) => {
    if (!tracking || event.touches.length !== 1) return;
    const deltaY = startY - event.touches[0].clientY;
    if (!moved && Math.abs(deltaY) < 4) return;
    moved = true;
    // 阻止页面跟随滚动，改为驱动 Ace 自身的滚动位置
    event.preventDefault();
    instance.session.setScrollTop(startScrollTop + deltaY);
  }, { passive: false });

  const stop = () => { tracking = false; };
  container.addEventListener('touchend', stop, { passive: true });
  container.addEventListener('touchcancel', stop, { passive: true });
}

async function initEditor() {
  try {
    const ace = await loadAce();

    const instance = ace.edit(els.result.editor, {
      readOnly: true,
      showPrintMargin: false,
      highlightActiveLine: false,
      highlightGutterLine: false,
      showFoldWidgets: false,
      showInvisibles: false,
      displayIndentGuides: false,
      behavioursEnabled: false,
      fontSize: 14,
      fontFamily: '"SF Mono", "Menlo", "Monaco", "Consolas", "Liberation Mono", monospace',
    });
    instance.session.setUseWorker(false);
    instance.session.setUseWrapMode(false);
    instance.session.setMode('ace/mode/text');
    instance.setTheme('ace/theme/textmate');
    instance.renderer.setScrollMargin(8, 8, 0, 0);

    const inputEl = instance.textInput?.getElement?.();
    if (inputEl) {
      inputEl.setAttribute('aria-label', 'UUID 生成结果');
      inputEl.setAttribute('autocapitalize', 'off');
      inputEl.setAttribute('autocorrect', 'off');
    }

    instance.session.setValue(outputText, -1);
    instance.clearSelection();
    editor = instance;

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        editor?.resize();
      }).observe(els.result.editor);
    }
    enableTouchScroll(els.result.editor, instance);
  } catch (error) {
    console.error('[Streack.webtool.uuid/editor] 加载 Ace 编辑器失败：', error);
    editor = null;
    showEditorFallback('结果编辑器（Ace）加载失败，请检查网络连接后刷新页面。\n已生成的 UUID 仍可通过「复制」或「下载」获取。');
  }
}

// ============================================================
// Worker 通信
// ============================================================

function failInitialization(message) {
  workerReady = false;
  isProcessing = false;
  clearTimeout(stillNoticeTimer);
  console.error('[Streack.webtool.uuid/initialize]', message);
  msg('初始化时发生错误', '好', true);
  setOutput(message);
  refreshControls();
}

function handleWorkerMessage(event) {
  const data = event.data || {};

  switch (data.type) {
    case 'ready': {
      workerReady = true;
      clearOutput();
      break;
    }
    case 'result': {
      clearTimeout(stillNoticeTimer);
      isProcessing = false;
      hasOutput = true;
      setOutput((data.result || []).join('\n'));
      refreshControls();
      break;
    }
    case 'error': {
      clearTimeout(stillNoticeTimer);
      isProcessing = false;
      hasOutput = false;
      console.error('[Streack.webtool.uuid/worker] Worker返回错误：', data.message);
      msg(`UUID 生成失败：\n${data.message}`, '好', true, 10000);
      setOutput('发生错误。');
      refreshControls();
      break;
    }
    case 'init-error': {
      failInitialization(data.message || '未能加载库 uuid.js。检查网络连接并升级浏览器版本后再试。');
      break;
    }
  }
}

function handleWorkerError(event) {
  console.error('[Streack.webtool.uuid/worker] Worker发生错误：', event);
  const message = event?.message || '未知错误';
  if (isProcessing) {
    clearTimeout(stillNoticeTimer);
    isProcessing = false;
    hasOutput = false;
    msg(`Streack.webtool.uuid/worker 抛出了错误：\n${message}`, '好', true, 10000);
    setOutput('发生错误。');
    refreshControls();
  } else {
    failInitialization('未能加载 UUID 生成组件。检查网络连接并升级浏览器版本后再试。');
  }
}

function initWorker() {
  if (typeof Worker !== 'function') {
    failInitialization('当前浏览器不支持 Web Worker，无法使用此工具。');
    return;
  }

  try {
    worker = new Worker(new URL('./uuid_generator.worker.js', import.meta.url));
  } catch (error) {
    console.error('[Streack.webtool.uuid/initialize] 无法创建 Worker：', error);
    failInitialization('未能加载库 uuid-worker。检查网络连接并升级浏览器版本后再试。');
    return;
  }

  worker.addEventListener('message', handleWorkerMessage);
  worker.addEventListener('error', handleWorkerError);
}

// ============================================================
// 表单交互
// ============================================================

function isV3OrV5(version) {
  return version === '3' || version === '5';
}

function syncV35Visibility() {
  els.v35.root.hidden = !isV3OrV5(els.version.value);
}

function selectedPickerValue(picker) {
  const selected = picker.options?.[picker.selectedIndex];
  return selected ? selected.value : picker.value;
}

els.number.addEventListener('change', (event) => {
  const input = event.currentTarget;
  let value = Number.parseInt(input.value, 10);

  if (Number.isNaN(value) || value < 1) {
    value = 1;
  } else if (value > MAX_COUNT) {
    msg(`指定的数量 ${value} 超出浏览器所支持上限。`, '好', true);
    value = 1;
  }

  input.value = String(value);
  els.numberNotice.textContent = value > WARN_COUNT
    ? '数量过大会增加生成耗时与内存占用，同时设置项不会自动保存。'
    : '';
});

els.version.addEventListener('change', syncV35Visibility);
syncV35Visibility();

els.v35.namespaceSelect.addEventListener('change', (event) => {
  const value = selectedPickerValue(event.currentTarget);
  if (value === 'custom') {
    els.v35.namespace.readOnly = false;
    els.v35.namespace.value = '';
  } else {
    els.v35.namespace.readOnly = true;
    els.v35.namespace.value = value;
  }
});

els.v35.namespace.addEventListener('change', (event) => {
  if (event.currentTarget.value !== '') event.currentTarget.error = false;
});

els.v35.name.addEventListener('change', (event) => {
  if (event.currentTarget.value !== '') event.currentTarget.error = false;
});

els.clearBtn.addEventListener('click', clearOutput);

els.downloadBtn.addEventListener('click', () => {
  if (!hasOutput) {
    msg('你还没有生成任何 UUID，该下载什么呢？', '好', true);
    return;
  }

  const blob = new Blob([outputText], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `uuid-${new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_')}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
});

els.copyBtn.addEventListener('click', () => {
  if (!hasOutput) {
    msg('你还没有生成任何 UUID，该复制什么呢？', '好', true);
    return;
  }
  CopyText(outputText);
});

els.spawnBtn.addEventListener('click', () => {
  if (isProcessing) return;

  if (!workerReady || !worker) {
    msg('尚未初始化，请稍后再试……', '好', true);
    return;
  }

  const version = els.version.value;
  if (version === '1_6') {
    msg('V1 与 V6 互转尚未实现，敬请期待。', '好', true);
    return;
  }

  if (isV3OrV5(version)) {
    if (!els.v35.name.value) {
      els.v35.name.error = true;
      msg('「名称」不能为空', '好', true);
      return;
    }
    if (!UUID_PATTERN.test(els.v35.namespace.value)) {
      els.v35.namespace.error = true;
      msg('「命名空间」需为一个有效 UUID', '好', true);
      return;
    }
  }

  const loop = Number.parseInt(els.number.value, 10);
  if (Number.isNaN(loop) || loop < 1 || loop > MAX_COUNT) {
    msg('「生成数量」需为 1 至 4294967295 之间的整数。', '好', true);
    return;
  }

  isProcessing = true;
  hasOutput = false;
  setOutput('正在生成……');
  refreshControls();

  clearTimeout(stillNoticeTimer);
  stillNoticeTimer = setTimeout(() => {
    if (isProcessing) setOutput('仍在生成……');
  }, 10000);

  worker.postMessage({
    loop,
    version,
    v3_5: {
      namespace: els.v35.namespace.value,
      name: els.v35.name.value,
    },
    format: els.format.value,
    capitalize: els.capitalize.checked,
    dash: els.dash.checked,
  });
});

// ============================================================
// 初始化
// ============================================================

refreshControls();
initEditor();
initWorker();

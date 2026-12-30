/**
 * Streack · UUID 生成器 Worker
 *
 * 动态加载 uuid.js（MIT License @ https://github.com/uuidjs/uuid）
 * 并在 Worker 内完成批量生成与格式转换，避免阻塞主线程。
 *
 * 消息协议：
 *   发出 → { type: 'ready' } / { type: 'init-error', message }
 *   接收 ← { loop, version, v3_5: { namespace, name }, format, capitalize, dash }
 *   发出 → { type: 'result', result } / { type: 'error', message }
 */

const UUID_LIB_URL = 'https://rs.kdxiaoyi.top/res/scripts/js/uuid@11.1.0/dist/esm-browser/index.js';
const MAX_COUNT = 4294967295;

let uuidLib = null;
let fatalMessage = '';

const ready = import(UUID_LIB_URL)
  .then((module) => {
    uuidLib = module;
    self.postMessage({ type: 'ready' });
  })
  .catch((error) => {
    console.error('[Streack.webtool.uuid/worker/initialize] 无法加载 uuid.js：', error);
    fatalMessage = '未能加载库 uuid.js。检查网络连接并升级浏览器版本后再试。';
    self.postMessage({ type: 'init-error', message: fatalMessage });
  });

function bytesFromUuid(uuidString) {
  return uuidLib.parse(uuidString);
}

function formatUuid(rawUuid, { dash, format, capitalize }) {
  let output;

  switch (format) {
    case 'bin': {
      output = Array.from(bytesFromUuid(rawUuid), (b) => b.toString(2).padStart(8, '0')).join('');
      break;
    }
    case 'binA': {
      output = `[${Array.from(bytesFromUuid(rawUuid), (b) => b.toString(2).padStart(8, '0')).join(',')}]`;
      break;
    }
    case 'dec': {
      output = Array.from(bytesFromUuid(rawUuid), (b) => b.toString(10).padStart(3, '0')).join(',');
      break;
    }
    case 'decA': {
      output = `[${Array.from(bytesFromUuid(rawUuid), (b) => b.toString(10).padStart(3, '0')).join(',')}]`;
      break;
    }
    case 'hexA': {
      output = `[${Array.from(bytesFromUuid(rawUuid), (b) => b.toString(16).padStart(2, '0')).join(',')}]`;
      break;
    }
    case 'base64': {
      const bytes = bytesFromUuid(rawUuid);
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      output = btoa(binary);
      break;
    }
    default: {
      output = dash ? rawUuid : rawUuid.replace(/-/g, '');
      break;
    }
  }

  if (capitalize && format !== 'base64') output = output.toUpperCase();
  return output;
}

function generateRawUuid(request) {
  switch (request.version) {
    case '1':
      return uuidLib.v1();
    case '3':
      return uuidLib.v3(request.v3_5.name, request.v3_5.namespace);
    case '5':
      return uuidLib.v5(request.v3_5.name, request.v3_5.namespace);
    case '6':
      return uuidLib.v6();
    case '7':
      return uuidLib.v7();
    case '8':
      // V8 为用户自定义算法；本工具沿用 V4 实现（与界面说明一致）
    case '4':
    default:
      return uuidLib.v4();
  }
}

self.onmessage = async (event) => {
  const request = event.data || {};

  if (!uuidLib) await ready;
  if (!uuidLib) {
    self.postMessage({ type: 'error', message: fatalMessage || 'UUID 库尚未就绪。' });
    return;
  }

  try {
    const loop = Number(request.loop);
    if (!Number.isInteger(loop) || loop < 1 || loop > MAX_COUNT) {
      throw new RangeError('生成数量无效。');
    }
    if (request.version === '1_6') {
      throw new Error('V1 与 V6 互转尚未实现。');
    }
    if ((request.version === '3' || request.version === '5') && !uuidLib.validate(request.v3_5?.namespace)) {
      throw new Error('命名空间不是有效的 UUID。');
    }

    const result = new Array(loop);
    for (let i = 0; i < loop; i++) {
      result[i] = formatUuid(generateRawUuid(request), request);
    }

    self.postMessage({ type: 'result', result });
  } catch (error) {
    console.error('[Streack.webtool.uuid/worker] 生成失败：', error);
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

import { pmdStorage } from "../frame/storage.js";
import { msg } from "../frame/utils.js";

const BtnContent = Object.freeze({
  play: `<s-icon slot="trigger"><svg viewBox="0 -960 960 960"><path d="M560-131v-82q90-26 145-100t55-168q0-94-55-168T560-749v-82q124 28 202 125.5T840-481q0 127-78 224.5T560-131ZM120-360v-240h160l200-200v640L280-360H120Zm440 40v-322q47 22 73.5 66t26.5 96q0 51-26.5 94.5T560-320ZM400-606l-86 86H200v80h114l86 86v-252ZM300-480Z"></path></svg></s-icon>点按以暂停背景音乐`,
  pause: `<s-icon slot="trigger"><svg viewBox="0 -960 960 960"><path d="M792-56 671-177q-25 16-53 27.5T560-131v-82q14-5 27.5-10t25.5-12L480-368v208L280-360H120v-240h128L56-792l56-56 736 736-56 56Zm-8-232-58-58q17-31 25.5-65t8.5-70q0-94-55-168T560-749v-82q124 28 202 125.5T840-481q0 53-14.5 102T784-288ZM650-422l-90-90v-130q47 22 73.5 66t26.5 96q0 15-2.5 29.5T650-422ZM480-592 376-696l104-104v208Zm-80 238v-94l-72-72H200v80h114l86 86Zm-36-130Z"></path></svg></s-icon>点按以播放背景音乐`,
});

export function initBgm() {
  const AUDIO_SELECTOR = 'audio#page-bgm';
  const TOOLBAR_ID = 'toolbar1';
  const BTN_ID = 'toolbar1-bgm-control-btn';
  const COOKIE_KEY = 'streack-app/plugins.bgm.enabled';

  const bgmElement = document.querySelector(AUDIO_SELECTOR);
  if (!bgmElement) {
    console.warn(
      '[streack-app/plugins.bgm] 未找到 audio#page-bgm 元素，已跳过 BGM 初始化'
    );
    return;
  }

  // 防止重复初始化（SPA 路由切换时常见）
  if (bgmElement.__bgmInitialized) {
    return;
  }
  bgmElement.__bgmInitialized = true;

  // ---------- loop 默认开启 ----------
  if (bgmElement.getAttribute('loop') === null) {
    bgmElement.setAttribute('loop', 'true');
  }
  bgmElement.loop = true;

  // ---------- 注入标题栏按钮 ----------
  let controlBtn = document.getElementById(BTN_ID);
  if (!controlBtn) {
    controlBtn = document.createElement('s-tooltip');
    controlBtn.setAttribute('id', BTN_ID);
    controlBtn.setAttribute('clickable', 'true');
    document.getElementById(TOOLBAR_ID)?.appendChild(controlBtn);
  }

  // ---------- 唯一事实来源：audio 状态 ----------
  function isAudioPlaying() {
    return !bgmElement.paused && !bgmElement.ended && bgmElement.readyState > 2;
  }

  // ---------- UI 同步（唯一出口） ----------
  function syncControlBtn() {
    controlBtn.innerHTML = isAudioPlaying()
      ? BtnContent.play
      : BtnContent.pause;
    controlBtn.setAttribute(
      'data-playing',
      isAudioPlaying() ? 'true' : 'false'
    );
  }

  // ---------- 绑定 audio 事件（UI 永远跟着 audio 走） ----------
  const events = ['play', 'playing', 'pause', 'ended', 'emptied', 'loadeddata'];
  events.forEach((evt) => {
    bgmElement.addEventListener(evt, syncControlBtn);
  });

  // 音量/静音变化也可能导致 UI 需要刷新（可选）
  bgmElement.addEventListener('volumechange', syncControlBtn);

  // ---------- 点击按钮：只发命令，不改状态 ----------
  controlBtn.addEventListener('click', () => {
    if (isAudioPlaying()) {
      bgmElement.pause();
      pmdStorage.Cookies.set(COOKIE_KEY, 'false', null, '/');
    } else {
      const p = bgmElement.play();
      if (p && p.then) {
        p.then(() => {
          pmdStorage.Cookies.set(COOKIE_KEY, 'true', null, '/');
        }).catch((e) => {
          console.warn('[streack-app/plugins.bgm] 播放失败：', e);
          syncControlBtn();
          msg(
            '无法播放背景音乐，请检查浏览器设置或网络环境' +
            (e instanceof Error ? '：' : '.') +
            (e instanceof Error ? e.message : ''),
            '好',
            'error',
            5000
          );
        });
      } else {
        // 老浏览器：play() 无返回值
        pmdStorage.Cookies.set(COOKIE_KEY, 'true', null, '/');
      }
    }
  });

  // ---------- 页面可见性：切后台/锁屏时保底同步 ----------
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      syncControlBtn();
    }
  });

  // ---------- 初始化 ----------
  // 不再动 autoplay 属性；只根据 Cookie 决定“要不要尝试自动播放”
  const userWantsPlay =
    pmdStorage.Cookies.get(COOKIE_KEY) !== 'false';

  if (userWantsPlay) {
    // 尝试播放；被拦截也无所谓，事件会保证 UI 正确
    const p = bgmElement.play();
    if (p && p.catch) {
      p.catch(() => {
        // 自动播放被拦截：这是正常情况，不弹错误，等用户手动点
        syncControlBtn();
      });
    }
  }

  // 首帧 UI 同步（此时可能还在加载，用真实状态）
  syncControlBtn();

  // 暴露一个手动销毁接口（可选，SPA 用）
  bgmElement.__bgmDispose = function disposeBGM() {
    events.forEach((evt) => {
      bgmElement.removeEventListener(evt, syncControlBtn);
    });
    bgmElement.removeEventListener('volumechange', syncControlBtn);
    bgmElement.__bgmInitialized = false;
  };
}
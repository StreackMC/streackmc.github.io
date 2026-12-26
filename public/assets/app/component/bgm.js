import { pmdStorage } from "../frame/storage.js";
import { msg } from "../frame/utils.js";

const BtnContent = Object.freeze({
  play: `<s-icon slot="trigger"><svg viewBox="0 -960 960 960"><path d="M560-131v-82q90-26 145-100t55-168q0-94-55-168T560-749v-82q124 28 202 125.5T840-481q0 127-78 224.5T560-131ZM120-360v-240h160l200-200v640L280-360H120Zm440 40v-322q47 22 73.5 66t26.5 96q0 51-26.5 94.5T560-320ZM400-606l-86 86H200v80h114l86 86v-252ZM300-480Z"></path></svg></s-icon>点按以暂停背景音乐`,
  pause: `<s-icon slot="trigger"><svg viewBox="0 -960 960 960"><path d="M792-56 671-177q-25 16-53 27.5T560-131v-82q14-5 27.5-10t25.5-12L480-368v208L280-360H120v-240h128L56-792l56-56 736 736-56 56Zm-8-232-58-58q17-31 25.5-65t8.5-70q0-94-55-168T560-749v-82q124 28 202 125.5T840-481q0 53-14.5 102T784-288ZM650-422l-90-90v-130q47 22 73.5 66t26.5 96q0 15-2.5 29.5T650-422ZM480-592 376-696l104-104v208Zm-80 238v-94l-72-72H200v80h114l86 86Zm-36-130Z"></path></svg></s-icon>点按以播放背景音乐`,
});

let isPlaying = false;

export function initBgm() {
  // 查找 BGM 元素
  const bgmElement = document.querySelector('audio#page-bgm');
  if (!bgmElement) {
    console.warn('[streack-app/plugins.bgm] 未找到 audio#page-bgm 元素，已跳过 BGM 初始化', bgmElement);
    return;
  }
  if (bgmElement.getAttribute('loop') === null) {
    // 如果没有设置 loop 属性，则默认循环播放
    bgmElement.setAttribute('loop', 'true');
  }

  // 注入标题栏控制按钮
  const controlBtn = document.createElement('s-tooltip');
  controlBtn.setAttribute('id', 'toolbar1-bgm-control-btn');
  controlBtn.setAttribute('clickable', 'true');
  document.getElementById('toolbar1')?.appendChild?.(controlBtn);

  // 取 Cookie 来判断要不要播放
  if (pmdStorage.Cookies.get("streack-app/plugins.bgm.enabled") == "false") {
    isPlaying = false;
    bgmElement.setAttribute('autoplay', 'false');
    controlBtn.innerHTML = BtnContent.pause;
  } else {/* 没有设置，默认播放 */
    isPlaying = true;
    bgmElement.setAttribute('autoplay', 'true');
    controlBtn.innerHTML = BtnContent.play;
  }

  // 点击按钮切换播放状态
  controlBtn.addEventListener('click', () => {
    if (isPlaying) {
      bgmElement.pause();
      isPlaying = false;
      controlBtn.innerHTML = BtnContent.pause;
      pmdStorage.Cookies.set("streack-app/plugins.bgm.enabled", "false", null, "/");
    } else {
      bgmElement.play().then(() => {
        isPlaying = true;
        controlBtn.innerHTML = BtnContent.play;
        pmdStorage.Cookies.set("streack-app/plugins.bgm.enabled", "true", null, "/");
      }).catch((e) => {
        console.warn('[streack-app/plugins.bgm] 播放失败：', e);
        isPlaying = false;
        controlBtn.innerHTML = BtnContent.pause;
        msg("无法播放背景音乐，请检查浏览器设置或网络环境" + (e instanceof Error ? '：' + e.message : '.'), "好", "error", 5000);
      });
    }
  });
}
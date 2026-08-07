const IMG_HIDE_CLASS = '__ext_auto_hide_img__';
const VID_HIDE_CLASS = '__ext_auto_hide_video__';
const CSS = `
.${IMG_HIDE_CLASS} img,
.${IMG_HIDE_CLASS} picture,
.${IMG_HIDE_CLASS} svg,
.${IMG_HIDE_CLASS} canvas,
.${IMG_HIDE_CLASS} input[type="image"],
.${IMG_HIDE_CLASS} embed,
.${IMG_HIDE_CLASS} object {
  visibility: hidden !important;
}
.${IMG_HIDE_CLASS},
.${IMG_HIDE_CLASS} *,
.${IMG_HIDE_CLASS} *::before,
.${IMG_HIDE_CLASS} *::after {
  background-image: none !important;
}
.${VID_HIDE_CLASS} video,
.${VID_HIDE_CLASS} [poster] {
  visibility: hidden !important;
}`;

let myTabId = null;
let globalHide = false;
let tabHide = false;
let tabShowVideo = false;
let cssInjected = false;

function injectCSS() {
  if (cssInjected) return;
  const style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);
  cssInjected = true;
}

function effectiveHideImg() {
  return globalHide || tabHide;
}

function effectiveHideVid() {
  return (globalHide || tabHide) && !tabShowVideo;
}

function applyHide() {
  injectCSS();
  document.documentElement.classList.toggle(IMG_HIDE_CLASS, effectiveHideImg());
  document.documentElement.classList.toggle(VID_HIDE_CLASS, effectiveHideVid());
}

function waitForDocumentElement() {
  return new Promise((resolve) => {
    if (document.documentElement) {
      resolve();
      return;
    }
    const observer = new MutationObserver(() => {
      if (document.documentElement) {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(document, { childList: true, subtree: false });
  });
}

function setupStorageListener() {
  chrome.storage.onChanged.addListener((changes, namespace) => {
    let changed = false;

    // Global toggle: sync storage
    if (namespace === 'sync' && changes.global_hide) {
      globalHide = changes.global_hide.newValue;
      changed = true;
    }

    // Per-tab toggles: session storage
    if (namespace === 'session' && myTabId != null) {
      const hideKey = `tab_${myTabId}_hide`;
      const showVideoKey = `tab_${myTabId}_show_video`;
      if (changes[hideKey]) {
        tabHide = changes[hideKey].newValue;
        changed = true;
      }
      if (changes[showVideoKey]) {
        tabShowVideo = changes[showVideoKey].newValue;
        changed = true;
      }
    }

    if (changed) applyHide();
  });
}

function setupMessageListener() {
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'toggle') {
      globalHide = message.globalHide;
      tabHide = message.tabHide;
      tabShowVideo = !!message.tabShowVideo;
      applyHide();
    }
  });
}

async function requestInit(retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'init' });
      return response;
    } catch (e) {
      if (i === retries - 1) throw e;
      await new Promise((r) => setTimeout(r, 100 * (i + 1)));
    }
  }
}

async function init() {
  setupMessageListener();
  setupStorageListener();

  await waitForDocumentElement();
  injectCSS();

  try {
    const response = await requestInit();
    myTabId = response.tabId;
    globalHide = response.globalHide;
    tabHide = response.tabHide;
    tabShowVideo = response.tabShowVideo;
    applyHide();
  } catch (e) {
    // Direct messages from background will still work via setupMessageListener
  }
}

init();

const HIDE_CLASS = '__ext_auto_hide_media__';
const CSS = `
.${HIDE_CLASS} img,
.${HIDE_CLASS} video,
.${HIDE_CLASS} picture,
.${HIDE_CLASS} svg,
.${HIDE_CLASS} canvas,
.${HIDE_CLASS} [poster],
.${HIDE_CLASS} input[type="image"],
.${HIDE_CLASS} embed,
.${HIDE_CLASS} object {
  visibility: hidden !important;
}
.${HIDE_CLASS},
.${HIDE_CLASS} *,
.${HIDE_CLASS} *::before,
.${HIDE_CLASS} *::after {
  background-image: none !important;
}`;

let myTabId = null;
let globalHide = false;
let tabHide = false;
let cssInjected = false;

function injectCSS() {
  if (cssInjected) return;
  const style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);
  cssInjected = true;
}

function effectiveHide() {
  return globalHide || tabHide;
}

function applyHide() {
  injectCSS();
  document.documentElement.classList.toggle(HIDE_CLASS, effectiveHide());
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

    // Per-tab toggle: session storage
    if (namespace === 'session' && myTabId != null) {
      const key = `tab_${myTabId}_hide`;
      if (changes[key]) {
        tabHide = changes[key].newValue;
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
    applyHide();
  } catch (e) {
    // Direct messages from background will still work via setupMessageListener
  }
}

init();

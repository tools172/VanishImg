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
  const hideImg = effectiveHideImg();
  const hideVid = effectiveHideVid();
  document.documentElement.classList.toggle(IMG_HIDE_CLASS, hideImg);
  document.documentElement.classList.toggle(VID_HIDE_CLASS, hideVid);
  // Scan immediately on toggle, so anything already rendered (including shadow
  // roots we missed earlier) is hidden right now. Content that appears after
  // this is picked up by the MutationObserver and the periodic re-scan.
  if (hideImg || hideVid) scanForShadowRoots(document.documentElement);
  updateShadowStyles(hideImg, hideVid);
}

// ---- Shadow DOM support -----------------------------------------------------
// Light-DOM selectors can't cross a shadow boundary, so media rendered inside
// shadow roots (e.g. MSN web components) is invisible to the <html>-class rules
// above. We discover every open shadow root, inject a small togglable <style>
// into it, and update it on every hide-state change. Closed shadow roots can't
// be reached from outside the page, so those are a known limitation.
const shadowStyles = new Map(); // ShadowRoot -> injected <style>
let shadowObserver = null;
let shadowScanTimer = null;

function shadowHideCSS(hideImg, hideVid) {
  let css = '';
  if (hideImg) {
    css += 'img,picture,svg,canvas,input[type="image"],embed,object{visibility:hidden !important;}';
    css += '*,*::before,*::after{background-image:none !important;}';
  }
  if (hideVid) {
    css += 'video,[poster]{visibility:hidden !important;}';
  }
  return css;
}

function registerShadowRoot(shadowRoot) {
  if (shadowStyles.has(shadowRoot)) return;
  const style = document.createElement('style');
  style.setAttribute('data-quick-hide', '1');
  shadowStyles.set(shadowRoot, style);
  shadowObserver.observe(shadowRoot, { childList: true, subtree: true });
  shadowRoot.appendChild(style);
  style.textContent = shadowHideCSS(effectiveHideImg(), effectiveHideVid());
}

function scanForShadowRoots(node) {
  if (!node) return;
  const candidates = [];
  if (node.nodeType === 1) candidates.push(node);
  if (node.querySelectorAll) {
    candidates.push(...node.querySelectorAll('*'));
  }
  for (const el of candidates) {
    if (el.shadowRoot) {
      registerShadowRoot(el.shadowRoot);
      // Always recurse — even into roots we already knew about — so nested
      // shadow roots attached asynchronously after our first pass are found.
      scanForShadowRoots(el.shadowRoot);
    }
  }
}

function onShadowMutations(mutations) {
  for (const m of mutations) {
    for (const n of m.addedNodes) {
      scanForShadowRoots(n);
    }
  }
}

function setupShadowObserver() {
  shadowObserver = new MutationObserver(onShadowMutations);
  shadowObserver.observe(document, { childList: true, subtree: true });
}

function updateShadowStyles(hideImg, hideVid) {
  const css = shadowHideCSS(hideImg, hideVid);
  for (const [root, style] of shadowStyles) {
    if (!style.isConnected) root.appendChild(style); // tree may have been re-rendered
    if (style.textContent !== css) style.textContent = css;
  }
}

function rescanShadowDOM() {
  const hideImg = effectiveHideImg();
  const hideVid = effectiveHideVid();
  if (!hideImg && !hideVid) return;
  scanForShadowRoots(document.documentElement);
  updateShadowStyles(hideImg, hideVid);
}

function startShadowScanning() {
  if (shadowScanTimer) return;
  // attachShadow() is not observable, so shadow roots created asynchronously
  // after their host is already in the DOM (common for ads) would otherwise be
  // missed. Re-scan periodically; idempotent thanks to the shadowStyles Map.
  shadowScanTimer = setInterval(rescanShadowDOM, 1200);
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
  setupShadowObserver();

  await waitForDocumentElement();
  injectCSS();
  scanForShadowRoots(document.documentElement);
  startShadowScanning();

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

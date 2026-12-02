const IMG_HIDE_CLASS = '__ext_auto_hide_img__';
const VID_HIDE_CLASS = '__ext_auto_hide_video__';
const IMG_MEDIA_SELECTOR =
  'img,picture,svg,canvas,input[type="image"],embed,object';
const VIDEO_MEDIA_SELECTOR = 'video,[poster]';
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
  syncInlineVisibility();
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
  const selector = desiredMediaSelector();
  if (!selector) return; // hiding off: leave page shadow trees untouched
  if (!shadowStyles.has(shadowRoot)) {
    const style = document.createElement('style');
    style.setAttribute('data-quick-hide', '1');
    shadowStyles.set(shadowRoot, style);
    shadowObserver.observe(shadowRoot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style']
    });
    shadowRoot.appendChild(style);
    style.textContent = shadowHideCSS(effectiveHideImg(), effectiveHideVid());
  }
  // Enforce even for an already-registered root: a host that was detached and
  // re-attached while hiding was on had its media restored on detach, so the
  // inline state must be re-applied immediately, not on the next 1.2s rescan.
  enforceInlineInScope(shadowRoot, selector);
}

function scanForShadowRoots(node) {
  if (!node) return;
  const roots = [];
  if (node.nodeType === 1 && node.shadowRoot) roots.push(node.shadowRoot);
  if (node.querySelectorAll) {
    // Iterate rather than spread: push(...querySelectorAll('*')) throws
    // RangeError on very large subtrees.
    for (const el of node.querySelectorAll('*')) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
    }
  }
  for (const root of roots) {
    registerShadowRoot(root);
    // Always recurse — even into roots we already knew about — so nested
    // shadow roots attached asynchronously after our first pass are found.
    scanForShadowRoots(root);
  }
}

function onShadowMutations(mutations) {
  const selector = desiredMediaSelector();
  let removed = false;
  for (const m of mutations) {
    if (m.type === 'attributes') {
      // The page rewrote a style attribute (possibly re-asserting
      // `visibility: visible !important`) — force the hidden state again.
      const target = m.target;
      if (
        selector &&
        target.nodeType === 1 &&
        target.isConnected &&
        target.matches(selector)
      ) {
        // Our own force writes exactly hidden/important; any other value is a
        // page write. Remember the page's latest value so unhide restores it
        // instead of the stale pre-hide snapshot.
        const record = inlineForced.get(target);
        if (record) {
          const value = target.style.getPropertyValue('visibility');
          const priority = target.style.getPropertyPriority('visibility');
          if (value !== 'hidden' || priority !== 'important') {
            record.value = value;
            record.priority = priority;
          }
        }
        forceInlineHidden(target);
      }
      continue;
    }
    if (m.removedNodes.length) removed = true;
    if (!selector) continue; // hiding off: no scanning or DOM writes needed
    for (const n of m.addedNodes) {
      scanForShadowRoots(n);
      enforceInlineInScope(n, selector);
    }
  }
  if (removed) {
    // Drop tracking for media that left the document (or whose shadow host
    // was removed) so detached elements aren't pinned in memory while hidden.
    // Do this after all records: a node moved within the page is connected
    // again by now and must stay forced.
    for (const el of [...inlineForced.keys()]) {
      if (!el.isConnected) restoreInlineHidden(el);
    }
  }
}

function setupShadowObserver() {
  shadowObserver = new MutationObserver(onShadowMutations);
  shadowObserver.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style']
  });
}

function pruneDetachedShadowRoots() {
  for (const [root, style] of shadowStyles) {
    if (!root.host.isConnected) {
      shadowStyles.delete(root);
      if (style.parentNode) style.remove();
    }
  }
}

function updateShadowStyles(hideImg, hideVid) {
  pruneDetachedShadowRoots();
  const css = shadowHideCSS(hideImg, hideVid);
  for (const [root, style] of shadowStyles) {
    if (!style.isConnected) root.appendChild(style); // tree may have been re-rendered
    if (style.textContent !== css) style.textContent = css;
  }
}

function rescanShadowDOM() {
  const hideImg = effectiveHideImg();
  const hideVid = effectiveHideVid();
  if (hideImg || hideVid) {
    scanForShadowRoots(document.documentElement);
    updateShadowStyles(hideImg, hideVid);
  }
  syncInlineVisibility();
}

function startShadowScanning() {
  if (shadowScanTimer) return;
  // attachShadow() is not observable, so shadow roots created asynchronously
  // after their host is already in the DOM (common for ads) would otherwise be
  // missed. Re-scan periodically; idempotent thanks to the shadowStyles Map.
  shadowScanTimer = setInterval(rescanShadowDOM, 1200);
}

// ---- Inline-style enforcement ------------------------------------------------
// Some pages force media visible with an inline declaration such as
// `style="visibility: visible !important"` (Baidu Baijiahao does this on article
// images). An inline !important declaration outranks every author stylesheet
// !important rule — including the injected CSS above — so the class-based rules
// cannot win. Mirror the hidden state into the element's own inline style (the
// same mechanism the page uses) and re-assert it whenever the page rewrites the
// style attribute. Original inline values are restored when hiding is off.
const inlineForced = new Map(); // Element -> { value, priority } original inline visibility

function desiredMediaSelector() {
  const parts = [];
  if (effectiveHideImg()) parts.push(IMG_MEDIA_SELECTOR);
  if (effectiveHideVid()) parts.push(VIDEO_MEDIA_SELECTOR);
  return parts.join(',');
}

function forceInlineHidden(el) {
  if (!inlineForced.has(el)) {
    inlineForced.set(el, {
      value: el.style.getPropertyValue('visibility'),
      priority: el.style.getPropertyPriority('visibility'),
      hadStyle: el.hasAttribute('style')
    });
  }
  if (
    el.style.getPropertyValue('visibility') !== 'hidden' ||
    el.style.getPropertyPriority('visibility') !== 'important'
  ) {
    el.style.setProperty('visibility', 'hidden', 'important');
  }
}

function restoreInlineHidden(el) {
  const original = inlineForced.get(el);
  if (!original) return;
  inlineForced.delete(el);
  if (original.value) {
    el.style.setProperty('visibility', original.value, original.priority);
    return;
  }
  el.style.removeProperty('visibility');
  // CSSOM materializes a style attribute even on elements that had none;
  // drop it when empty so a hide/unhide cycle leaves no trace.
  if (!original.hadStyle && el.getAttribute('style') === '') {
    el.removeAttribute('style');
  }
}

function enforceInlineInScope(scope, selector) {
  if (!scope || !selector) return;
  if (scope.nodeType === 1 && scope.matches(selector)) forceInlineHidden(scope);
  if (scope.querySelectorAll) {
    for (const el of scope.querySelectorAll(selector)) forceInlineHidden(el);
  }
}

function syncInlineVisibility() {
  pruneDetachedShadowRoots();
  const selector = desiredMediaSelector();
  if (!selector) {
    for (const el of [...inlineForced.keys()]) restoreInlineHidden(el);
    return;
  }
  enforceInlineInScope(document, selector);
  for (const root of shadowStyles.keys()) enforceInlineInScope(root, selector);
  // Restore anything that no longer matches the active state (e.g. the image
  // hide was turned off while videos stay hidden) or left the document.
  for (const el of [...inlineForced.keys()]) {
    if (!el.isConnected || !el.matches(selector)) restoreInlineHidden(el);
  }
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
  // No shadow-root scan here: the stored state isn't known yet. applyHide()
  // scans immediately when hiding turns out to be on; when it's off we leave
  // page shadow trees untouched.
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

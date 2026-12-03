// Allow content scripts to read session storage and receive onChanged events
// for it. Without this, Channel 1 (storage) is silent in content scripts.
// Guarded so an unavailable setAccessLevel can never take down the SW.
try {
  chrome.storage.session.setAccessLevel({
    accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS'
  }).catch(() => {});
} catch (e) {}

// Single keyboard shortcut: toggle the ACTIVE tab hidden/normal.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-hide') return;
  console.log('[vanish-img] shortcut fired:', command);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id == null) return;
  console.log('[vanish-img] toggling tab', tab.id);
  const session = await chrome.storage.session.get(`tab_${tab.id}_hide`);
  const current = session[`tab_${tab.id}_hide`] || false;
  await handleToggleTab(tab.id, !current);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'init':
      handleInit(sender).then(sendResponse);
      return true;
    case 'getState':
      handleGetState(message.tabId).then(sendResponse);
      return true;
    case 'toggleTab':
      handleToggleTab(message.tabId, message.newValue).then(sendResponse);
      return true;
    case 'toggleTabShowVideo':
      handleToggleTabShowVideo(message.tabId, message.newValue).then(sendResponse);
      return true;
    case 'toggleGlobal':
      handleToggleGlobal(message.newValue).then(sendResponse);
      return true;
  }
});

async function handleInit(sender) {
  const tabId = sender.tab ? sender.tab.id : null;
  const sync = await chrome.storage.sync.get('global_hide');
  const globalHide = sync.global_hide || false;

  let tabHide = false;
  let tabShowVideo = false;
  if (tabId != null) {
    const session = await chrome.storage.session.get([
      `tab_${tabId}_hide`,
      `tab_${tabId}_show_video`
    ]);
    tabHide = session[`tab_${tabId}_hide`] || false;
    tabShowVideo = session[`tab_${tabId}_show_video`] || false;
  }

  return { tabId, globalHide, tabHide, tabShowVideo };
}

async function handleGetState(tabId) {
  const [sync, session] = await Promise.all([
    chrome.storage.sync.get('global_hide'),
    chrome.storage.session.get([
      `tab_${tabId}_hide`,
      `tab_${tabId}_show_video`
    ])
  ]);
  return {
    tabHide: session[`tab_${tabId}_hide`] || false,
    tabShowVideo: session[`tab_${tabId}_show_video`] || false,
    globalHide: sync.global_hide || false
  };
}

async function sendToTabFrames(tabId, globalHide, tabHide, tabShowVideo) {
  // Channel 1: session storage (reaches cross-origin iframes)
  await chrome.storage.session.set({
    [`tab_${tabId}_hide`]: tabHide,
    [`tab_${tabId}_show_video`]: tabShowVideo
  });

  // Channel 2: direct message to all frames (faster timing)
  const payload = { action: 'toggle', globalHide, tabHide, tabShowVideo };
  try {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    for (const frame of frames) {
      chrome.tabs.sendMessage(tabId, payload, { frameId: frame.frameId }).catch(() => {});
    }
  } catch (e) {
    chrome.tabs.sendMessage(tabId, payload).catch(() => {});
  }
}

async function handleToggleTab(tabId, newValue) {
  const sync = await chrome.storage.sync.get('global_hide');
  const globalHide = sync.global_hide || false;
  // Must read sibling key first: writing {key: undefined} would DELETE it.
  const session = await chrome.storage.session.get(`tab_${tabId}_show_video`);
  const tabShowVideo = session[`tab_${tabId}_show_video`] || false;
  await sendToTabFrames(tabId, globalHide, newValue, tabShowVideo);
  return { success: true };
}

async function handleToggleTabShowVideo(tabId, newValue) {
  const sync = await chrome.storage.sync.get('global_hide');
  const globalHide = sync.global_hide || false;
  // Must read sibling key first: writing {key: undefined} would DELETE it.
  const session = await chrome.storage.session.get(`tab_${tabId}_hide`);
  const tabHide = session[`tab_${tabId}_hide`] || false;
  await sendToTabFrames(tabId, globalHide, tabHide, newValue);
  return { success: true };
}

async function handleToggleGlobal(newValue) {
  await chrome.storage.sync.set({ global_hide: newValue });

  // Propagate new global state to all open tabs without overwriting
  // per-tab preferences — each content script evaluates the effective flags.
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id != null) {
      const session = await chrome.storage.session.get([
        `tab_${tab.id}_hide`,
        `tab_${tab.id}_show_video`
      ]);
      const tabHide = session[`tab_${tab.id}_hide`] || false;
      const tabShowVideo = session[`tab_${tab.id}_show_video`] || false;

      const payload = {
        action: 'toggle',
        globalHide: newValue,
        tabHide,
        tabShowVideo
      };

      // Only send direct message + DON'T overwrite per-tab session state
      try {
        const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
        for (const frame of frames) {
          chrome.tabs.sendMessage(tab.id, payload, { frameId: frame.frameId }).catch(() => {});
        }
      } catch (e) {
        chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
      }
    }
  }

  return { success: true };
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await chrome.storage.session.remove([
    `tab_${tabId}_hide`,
    `tab_${tabId}_show_video`
  ]);
});

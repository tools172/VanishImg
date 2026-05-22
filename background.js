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
  if (tabId != null) {
    const session = await chrome.storage.session.get(`tab_${tabId}_hide`);
    tabHide = session[`tab_${tabId}_hide`] || false;
  }

  return { tabId, globalHide, tabHide };
}

async function handleGetState(tabId) {
  const [sync, session] = await Promise.all([
    chrome.storage.sync.get('global_hide'),
    chrome.storage.session.get(`tab_${tabId}_hide`)
  ]);
  return {
    tabHide: session[`tab_${tabId}_hide`] || false,
    globalHide: sync.global_hide || false
  };
}

async function sendToTabFrames(tabId, globalHide, tabHide) {
  // Channel 1: session storage (reaches cross-origin iframes)
  await chrome.storage.session.set({ [`tab_${tabId}_hide`]: tabHide });

  // Channel 2: direct message to all frames (faster timing)
  try {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    for (const frame of frames) {
      chrome.tabs.sendMessage(tabId, {
        action: 'toggle',
        globalHide,
        tabHide
      }, { frameId: frame.frameId }).catch(() => {});
    }
  } catch (e) {
    chrome.tabs.sendMessage(tabId, {
      action: 'toggle',
      globalHide,
      tabHide
    }).catch(() => {});
  }
}

async function handleToggleTab(tabId, newValue) {
  const sync = await chrome.storage.sync.get('global_hide');
  const globalHide = sync.global_hide || false;
  await sendToTabFrames(tabId, globalHide, newValue);
  return { success: true };
}

async function handleToggleGlobal(newValue) {
  await chrome.storage.sync.set({ global_hide: newValue });

  // Propagate new global state to all open tabs without overwriting
  // per-tab preferences — each content script evaluates: globalHide || tabHide
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id != null) {
      const session = await chrome.storage.session.get(`tab_${tab.id}_hide`);
      const tabHide = session[`tab_${tab.id}_hide`] || false;

      // Only send direct message + DON'T overwrite per-tab session state
      try {
        const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
        for (const frame of frames) {
          chrome.tabs.sendMessage(tab.id, {
            action: 'toggle',
            globalHide: newValue,
            tabHide
          }, { frameId: frame.frameId }).catch(() => {});
        }
      } catch (e) {
        chrome.tabs.sendMessage(tab.id, {
          action: 'toggle',
          globalHide: newValue,
          tabHide
        }).catch(() => {});
      }
    }
  }

  return { success: true };
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await chrome.storage.session.remove(`tab_${tabId}_hide`);
});

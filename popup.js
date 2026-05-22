async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  let state;
  try {
    state = await chrome.runtime.sendMessage({ action: 'getState', tabId: tab.id });
  } catch (e) {
    return;
  }

  const tabCheckbox = document.getElementById('tabHide');
  const globalCheckbox = document.getElementById('globalHide');

  tabCheckbox.checked = state.tabHide;
  globalCheckbox.checked = state.globalHide;

  tabCheckbox.addEventListener('change', () => {
    chrome.runtime.sendMessage({
      action: 'toggleTab',
      tabId: tab.id,
      newValue: tabCheckbox.checked
    }).catch(() => {});
  });

  globalCheckbox.addEventListener('change', () => {
    chrome.runtime.sendMessage({
      action: 'toggleGlobal',
      newValue: globalCheckbox.checked
    }).catch(() => {});
  });

  document.getElementById('helpLink').addEventListener('click', () => {
    chrome.tabs.create({ url: 'help.html' });
  });
}

init();

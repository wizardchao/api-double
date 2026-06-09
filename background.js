// background.js - MV3 service worker
// 1) 点击扩展图标 → 打开（或聚焦）工作台标签页
// 2) 接收工作台消息，发起 fetch，回传 status / statusText / headers / body
const WORKBENCH_URL = chrome.runtime.getURL('pages/index.html');

chrome.action.onClicked.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: WORKBENCH_URL });
  if (tabs && tabs.length) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.tabs.reload(tab.id);
    if (tab.windowId != null) {
      try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) {}
    }
  } else {
    await chrome.tabs.create({ url: WORKBENCH_URL });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'fetch') return;
  (async () => {
    try {
      const { url, init } = msg;
      const r = await fetch(url, init);
      const headers = [];
      r.headers.forEach((v, k) => headers.push([k, v]));
      const body = await r.text();
      sendResponse({
        ok: true,
        status: r.status,
        statusText: r.statusText,
        headers,
        body,
      });
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  })();
  return true; // 保持消息通道
});

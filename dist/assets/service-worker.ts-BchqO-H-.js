const OFFSCREEN_URL = chrome.runtime.getURL("src/offscreen/offscreen.html");
async function ensureOffscreen() {
  const existing = await chrome.offscreen.hasDocument();
  if (existing) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "Capture tab audio and run CREPE pitch inference"
  });
}
async function closeOffscreen() {
  const existing = await chrome.offscreen.hasDocument();
  if (existing) await chrome.offscreen.closeDocument();
}
let activePitchTabId = null;
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "audio-stream") return;
  port.onMessage.addListener((message) => {
    if (message.type === "AUDIO_FRAME") {
      chrome.runtime.sendMessage(message).catch(() => {
      });
    }
  });
});
chrome.runtime.onMessage.addListener(
  (message, sender, sendResponse) => {
    var _a;
    const tabId = ((_a = sender.tab) == null ? void 0 : _a.id) ?? activePitchTabId;
    if (message.type === "INIT_INFERENCE") {
      if (tabId) activePitchTabId = tabId;
      ensureOffscreen().then(() => {
        chrome.runtime.sendMessage({ type: "CREPE_INIT" }).catch(() => {
        });
      }).catch(console.error);
      return;
    }
    if (message.type === "NEED_STRATEGY_B") {
      if (!tabId) return;
      activePitchTabId = tabId;
      chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }).then(async (streamId) => {
        await ensureOffscreen();
        chrome.runtime.sendMessage({ type: "CREPE_INIT" }).catch(() => {
        });
        chrome.runtime.sendMessage({
          type: "START_OFFSCREEN",
          streamId
        });
      }).catch(console.error);
      return;
    }
    if (message.type === "PITCH") {
      if (activePitchTabId !== null) {
        chrome.tabs.sendMessage(activePitchTabId, message).catch(() => {
          activePitchTabId = null;
        });
      }
      return;
    }
    if (message.type === "INFERENCE_READY" || message.type === "INFERENCE_ERROR") {
      if (activePitchTabId !== null) {
        chrome.tabs.sendMessage(activePitchTabId, message).catch(() => {
          activePitchTabId = null;
        });
      }
      return;
    }
    if (message.type === "DEACTIVATE") {
      activePitchTabId = null;
      chrome.runtime.sendMessage({ type: "DEACTIVATE" }).catch(() => {
      });
      closeOffscreen().catch(() => {
      });
      return;
    }
    if (message.type === "SETTINGS_UPDATE") {
      chrome.runtime.sendMessage(message).catch(() => {
      });
      sendResponse == null ? void 0 : sendResponse({ ok: true });
      return;
    }
  }
);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.active !== void 0) {
    const active = Boolean(changes.active.newValue);
    chrome.action.setBadgeText({ text: active ? "ON" : "" });
    chrome.action.setBadgeBackgroundColor({ color: active ? "#4ade80" : "#333" });
  }
});
//# sourceMappingURL=service-worker.ts-BchqO-H-.js.map

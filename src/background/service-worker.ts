import type { ExtMessage } from "../types";

const OFFSCREEN_URL = chrome.runtime.getURL("src/offscreen/offscreen.html");

async function ensureOffscreen(): Promise<void> {
  const existing = await chrome.offscreen.hasDocument();
  if (existing) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "Capture tab audio and run CREPE pitch inference",
  });
}

async function closeOffscreen(): Promise<void> {
  const existing = await chrome.offscreen.hasDocument();
  if (existing) await chrome.offscreen.closeDocument();
}

let activePitchTabId: number | null = null;

// Long-lived port from the content script audio stream
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "audio-stream") return;

  port.onMessage.addListener((message: ExtMessage) => {
    if (message.type === "AUDIO_FRAME") {
      // Relay audio frames to the offscreen document for CREPE inference
      chrome.runtime
        .sendMessage<ExtMessage>(message)
        .catch(() => {});
    }
  });
});

chrome.runtime.onMessage.addListener(
  (message: ExtMessage, sender, sendResponse) => {
    const tabId = sender.tab?.id ?? activePitchTabId;

    if (message.type === "INIT_INFERENCE") {
      // Strategy A: content script captured audio — spin up offscreen for inference
      if (tabId) activePitchTabId = tabId;
      ensureOffscreen()
        .then(() => {
          chrome.runtime
            .sendMessage<ExtMessage>({ type: "CREPE_INIT" })
            .catch(() => {});
        })
        .catch(console.error);
      return;
    }

    if (message.type === "NEED_STRATEGY_B") {
      // Strategy A failed — offscreen should do getUserMedia capture too
      if (!tabId) return;
      activePitchTabId = tabId;

      chrome.tabCapture
        .getMediaStreamId({ targetTabId: tabId })
        .then(async (streamId) => {
          await ensureOffscreen();
          // If offscreen wasn't created yet, kick off CREPE load as well
          chrome.runtime
            .sendMessage<ExtMessage>({ type: "CREPE_INIT" })
            .catch(() => {});
          chrome.runtime.sendMessage<ExtMessage>({
            type: "START_OFFSCREEN",
            streamId,
          });
        })
        .catch(console.error);
      return;
    }

    if (message.type === "PITCH") {
      if (activePitchTabId !== null) {
        chrome.tabs
          .sendMessage(activePitchTabId, message)
          .catch(() => {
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
      chrome.runtime
        .sendMessage<ExtMessage>({ type: "DEACTIVATE" })
        .catch(() => {});
      closeOffscreen().catch(() => {});
      return;
    }

    if (message.type === "SETTINGS_UPDATE") {
      chrome.runtime
        .sendMessage<ExtMessage>(message)
        .catch(() => {});
      sendResponse?.({ ok: true });
      return;
    }
  }
);

// Badge indicator
chrome.storage.onChanged.addListener((changes) => {
  if (changes.active !== undefined) {
    const active = Boolean(changes.active.newValue);
    chrome.action.setBadgeText({ text: active ? "ON" : "" });
    chrome.action.setBadgeBackgroundColor({ color: active ? "#4ade80" : "#333" });
  }
});

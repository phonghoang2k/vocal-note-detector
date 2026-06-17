import type { ExtMessage, Settings } from "../types";
import { DEFAULT_SETTINGS } from "../types";
import { Overlay } from "./overlay";
import { AudioPipeline } from "./audio";

let overlay: Overlay | null = null;
let pipeline: AudioPipeline | null = null;
let currentSettings: Settings = { ...DEFAULT_SETTINGS };
let isActive = false;

function getVideoElement(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>("video.html5-main-video, video");
}

function waitForVideo(): Promise<HTMLVideoElement> {
  return new Promise((resolve) => {
    const el = getVideoElement();
    if (el) return resolve(el);

    const observer = new MutationObserver(() => {
      const found = getVideoElement();
      if (found) {
        observer.disconnect();
        resolve(found);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

async function activate(settings: Settings) {
  if (isActive) await deactivate();

  currentSettings = settings;
  isActive = true;

  if (!overlay) overlay = new Overlay();
  else overlay.mount();

  const videoEl = await waitForVideo();

  pipeline = new AudioPipeline(overlay, currentSettings, () => {
    chrome.runtime.sendMessage<ExtMessage>({
      type: "NEED_STRATEGY_B",
      tabId: 0,
    });
  });

  await pipeline.start(videoEl);
}

async function deactivate() {
  isActive = false;
  pipeline?.stop();
  pipeline = null;
  overlay?.destroy();
  overlay = null;
}

// Handle pitch messages from Strategy B (via service worker)
chrome.runtime.onMessage.addListener(
  (message: ExtMessage, _sender, sendResponse) => {
    if (message.type === "ACTIVATE") {
      activate(message.settings).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === "DEACTIVATE") {
      deactivate().then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === "PITCH") {
      overlay?.update(message.hz, message.clarity);
    }

    if (message.type === "INFERENCE_READY") {
      overlay?.showListening();
    }

    if (message.type === "INFERENCE_ERROR") {
      overlay?.showError(message.reason);
    }

    if (message.type === "SETTINGS_UPDATE") {
      Object.assign(currentSettings, message.settings);
      pipeline?.updateSettings(message.settings);
    }
  }
);

// YouTube SPA navigation — re-init when navigating to a new /watch page
let lastUrl = location.href;

const titleObserver = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;

    if (!location.pathname.startsWith("/watch")) {
      if (isActive) deactivate();
      return;
    }

    if (isActive) {
      // Reinitialise for the new video
      pipeline?.stop();
      pipeline = null;

      if (!overlay) overlay = new Overlay();

      waitForVideo().then((videoEl) => {
        if (!isActive || !overlay) return;
        pipeline = new AudioPipeline(overlay, currentSettings, () => {
          chrome.runtime.sendMessage<ExtMessage>({
            type: "NEED_STRATEGY_B",
            tabId: 0,
          });
        });
        pipeline.start(videoEl);
      });
    }
  }
});

titleObserver.observe(document.querySelector("title") ?? document.head, {
  childList: true,
  characterData: true,
  subtree: true,
});

// Restore active state on page load (navigated directly to /watch)
chrome.storage.sync.get(["active", "clarityThreshold", "minPitch", "maxPitch"]).then(
  (stored) => {
    const settings: Settings = {
      active: Boolean(stored.active),
      clarityThreshold: (stored.clarityThreshold as number) ?? DEFAULT_SETTINGS.clarityThreshold,
      minPitch: (stored.minPitch as number) ?? DEFAULT_SETTINGS.minPitch,
      maxPitch: (stored.maxPitch as number) ?? DEFAULT_SETTINGS.maxPitch,
    };
    if (settings.active) activate(settings);
  }
);

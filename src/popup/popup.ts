import type { ExtMessage, Settings } from "../types";
import { DEFAULT_SETTINGS } from "../types";

const toggleRow = document.getElementById("toggle-row")!;
const toggleStatus = document.getElementById("toggle-status")!;
const claritySlider = document.getElementById("clarity-slider") as HTMLInputElement;
const clarityValue = document.getElementById("clarity-value")!;
const minPitchInput = document.getElementById("min-pitch") as HTMLInputElement;
const maxPitchInput = document.getElementById("max-pitch") as HTMLInputElement;

let settings: Settings = { ...DEFAULT_SETTINGS };

function setActive(active: boolean) {
  settings.active = active;
  toggleRow.classList.toggle("active", active);
  toggleStatus.textContent = active ? "On — detecting…" : "Off";
  toggleStatus.className = "toggle-status" + (active ? " on" : "");
  chrome.storage.sync.set({ active });
}

async function sendToContentScript(msg: ExtMessage) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
    // Content script not yet loaded — settings saved, will restore on next load
  }
}

async function activate() {
  setActive(true);
  await sendToContentScript({ type: "ACTIVATE", settings });
}

async function deactivate() {
  setActive(false);
  await sendToContentScript({ type: "DEACTIVATE" });
  // Tear down Strategy B offscreen document if running
  chrome.runtime.sendMessage<ExtMessage>({ type: "DEACTIVATE" });
}

toggleRow.addEventListener("click", () => {
  if (settings.active) deactivate();
  else activate();
});

claritySlider.addEventListener("input", () => {
  const v = parseFloat(claritySlider.value);
  clarityValue.textContent = v.toFixed(2);
  settings.clarityThreshold = v;
  chrome.storage.sync.set({ clarityThreshold: v });
  sendToContentScript({ type: "SETTINGS_UPDATE", settings: { clarityThreshold: v } });
});

function onPitchRangeChange() {
  const min = parseInt(minPitchInput.value);
  const max = parseInt(maxPitchInput.value);
  if (min >= max) return;
  settings.minPitch = min;
  settings.maxPitch = max;
  chrome.storage.sync.set({ minPitch: min, maxPitch: max });
  sendToContentScript({ type: "SETTINGS_UPDATE", settings: { minPitch: min, maxPitch: max } });
}

minPitchInput.addEventListener("change", onPitchRangeChange);
maxPitchInput.addEventListener("change", onPitchRangeChange);

// Restore persisted state on popup open
chrome.storage.sync
  .get(["active", "clarityThreshold", "minPitch", "maxPitch"])
  .then((stored) => {
    settings = {
      active: Boolean(stored.active),
      clarityThreshold: (stored.clarityThreshold as number) ?? DEFAULT_SETTINGS.clarityThreshold,
      minPitch: (stored.minPitch as number) ?? DEFAULT_SETTINGS.minPitch,
      maxPitch: (stored.maxPitch as number) ?? DEFAULT_SETTINGS.maxPitch,
    };

    setActive(settings.active);
    claritySlider.value = String(settings.clarityThreshold);
    clarityValue.textContent = settings.clarityThreshold.toFixed(2);
    minPitchInput.value = String(settings.minPitch);
    maxPitchInput.value = String(settings.maxPitch);
  });

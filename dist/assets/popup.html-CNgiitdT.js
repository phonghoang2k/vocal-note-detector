import "./modulepreload-polyfill-DaKOjhqt.js";
import { D as DEFAULT_SETTINGS } from "./types-BAnMkyyI.js";
const toggleRow = document.getElementById("toggle-row");
const toggleStatus = document.getElementById("toggle-status");
const claritySlider = document.getElementById("clarity-slider");
const clarityValue = document.getElementById("clarity-value");
const minPitchInput = document.getElementById("min-pitch");
const maxPitchInput = document.getElementById("max-pitch");
let settings = { ...DEFAULT_SETTINGS };
function setActive(active) {
  settings.active = active;
  toggleRow.classList.toggle("active", active);
  toggleStatus.textContent = active ? "On — detecting…" : "Off";
  toggleStatus.className = "toggle-status" + (active ? " on" : "");
  chrome.storage.sync.set({ active });
}
async function sendToContentScript(msg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!(tab == null ? void 0 : tab.id)) return;
  try {
    await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
  }
}
async function activate() {
  setActive(true);
  await sendToContentScript({ type: "ACTIVATE", settings });
}
async function deactivate() {
  setActive(false);
  await sendToContentScript({ type: "DEACTIVATE" });
  chrome.runtime.sendMessage({ type: "DEACTIVATE" });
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
chrome.storage.sync.get(["active", "clarityThreshold", "minPitch", "maxPitch"]).then((stored) => {
  settings = {
    active: Boolean(stored.active),
    clarityThreshold: stored.clarityThreshold ?? DEFAULT_SETTINGS.clarityThreshold,
    minPitch: stored.minPitch ?? DEFAULT_SETTINGS.minPitch,
    maxPitch: stored.maxPitch ?? DEFAULT_SETTINGS.maxPitch
  };
  setActive(settings.active);
  claritySlider.value = String(settings.clarityThreshold);
  clarityValue.textContent = settings.clarityThreshold.toFixed(2);
  minPitchInput.value = String(settings.minPitch);
  maxPitchInput.value = String(settings.maxPitch);
});
//# sourceMappingURL=popup.html-CNgiitdT.js.map

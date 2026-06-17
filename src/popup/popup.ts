import type { ExtMessage, Settings } from "../types";
import { DEFAULT_SETTINGS } from "../types";

const toggleRow = document.getElementById("toggle-row")!;
const toggleStatus = document.getElementById("toggle-status")!;
const claritySlider = document.getElementById("clarity-slider") as HTMLInputElement;
const clarityValue = document.getElementById("clarity-value")!;
const minPitchInput = document.getElementById("min-pitch") as HTMLSelectElement;
const maxPitchInput = document.getElementById("max-pitch") as HTMLSelectElement;

let settings: Settings = { ...DEFAULT_SETTINGS };

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MIN_MIDI = 36; // C2
const MAX_MIDI = 96; // C7

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function midiToLabel(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

function hzToNearestMidi(hz: number): number {
  const midi = Math.round(12 * Math.log2(hz / 440) + 69);
  return Math.max(MIN_MIDI, Math.min(MAX_MIDI, midi));
}

function fillPitchOptions() {
  const options: string[] = [];
  for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
    options.push(`<option value="${midi}">${midiToLabel(midi)}</option>`);
  }
  const markup = options.join("");
  minPitchInput.innerHTML = markup;
  maxPitchInput.innerHTML = markup;
}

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
  let minMidi = parseInt(minPitchInput.value, 10);
  let maxMidi = parseInt(maxPitchInput.value, 10);
  if (minMidi >= maxMidi) {
    if (document.activeElement === minPitchInput) {
      minMidi = maxMidi - 1;
      minPitchInput.value = String(minMidi);
    } else {
      maxMidi = minMidi + 1;
      maxPitchInput.value = String(maxMidi);
    }
  }

  const minHz = midiToHz(minMidi);
  const maxHz = midiToHz(maxMidi);
  settings.minPitch = minHz;
  settings.maxPitch = maxHz;
  chrome.storage.sync.set({ minPitch: minHz, maxPitch: maxHz });
  sendToContentScript({
    type: "SETTINGS_UPDATE",
    settings: { minPitch: minHz, maxPitch: maxHz },
  });
}

minPitchInput.addEventListener("change", onPitchRangeChange);
maxPitchInput.addEventListener("change", onPitchRangeChange);

fillPitchOptions();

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
    minPitchInput.value = String(hzToNearestMidi(settings.minPitch));
    maxPitchInput.value = String(hzToNearestMidi(settings.maxPitch));
    onPitchRangeChange();
  });

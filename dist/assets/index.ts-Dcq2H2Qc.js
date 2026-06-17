var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
import { D as DEFAULT_SETTINGS } from "./types-BAnMkyyI.js";
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function hzToNote(hz) {
  const midi = 12 * Math.log2(hz / 440) + 69;
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const octave = Math.floor(rounded / 12) - 1;
  const name = NAMES[(rounded % 12 + 12) % 12] + octave;
  return { name, cents };
}
const CSS = `
.pd-overlay {
  position: fixed;
  z-index: 2147483647;
  width: 188px;
  padding: 14px 16px 12px;
  background: rgba(8, 8, 18, 0.62);
  backdrop-filter: blur(18px) saturate(180%);
  -webkit-backdrop-filter: blur(18px) saturate(180%);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 14px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.07);
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  color: #fff;
  user-select: none;
  cursor: grab;
  transition: opacity 220ms cubic-bezier(0.4,0,0.2,1), transform 220ms cubic-bezier(0.4,0,0.2,1);
  will-change: opacity, transform;
}
.pd-overlay.pd-hidden {
  opacity: 0;
  transform: scale(0.94) translateY(4px);
  pointer-events: none;
}
.pd-overlay.pd-grabbing { cursor: grabbing; }

.pd-header {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
}
.pd-icon {
  font-size: 13px;
  opacity: 0.6;
  line-height: 1;
  margin-bottom: 2px;
}
.pd-note {
  font-size: 34px;
  font-weight: 800;
  letter-spacing: -1.5px;
  line-height: 1;
  color: #fff;
  flex: 1;
}
.pd-cents {
  font-size: 12px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 20px;
  letter-spacing: 0.2px;
  align-self: center;
}
.pd-cents.in-tune  { background: rgba(74,222,128,0.18); color: #4ade80; }
.pd-cents.close    { background: rgba(251,191,36,0.18);  color: #fbbf24; }
.pd-cents.off      { background: rgba(248,113,113,0.18); color: #f87171; }

.pd-divider {
  height: 1px;
  background: rgba(255,255,255,0.08);
  margin: 8px 0;
}

.pd-hz {
  font-size: 11px;
  letter-spacing: 0.5px;
  font-variant-numeric: tabular-nums;
  color: rgba(255,255,255,0.4);
  font-family: 'SF Mono', 'Fira Code', monospace;
  margin-bottom: 8px;
}

.pd-clarity-row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.pd-clarity-track {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: rgba(255,255,255,0.1);
  overflow: hidden;
}
.pd-clarity-fill {
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(90deg, #4ade80, #22d3ee);
  transition: width 80ms ease-out;
}
.pd-clarity-pct {
  font-size: 10px;
  color: rgba(255,255,255,0.35);
  font-variant-numeric: tabular-nums;
  width: 26px;
  text-align: right;
}
`;
const STORAGE_KEY = "pd_overlay_pos";
const SILENCE_TIMEOUT = 1500;
class Overlay {
  constructor() {
    __publicField(this, "el");
    __publicField(this, "noteEl");
    __publicField(this, "centsEl");
    __publicField(this, "hzEl");
    __publicField(this, "fillEl");
    __publicField(this, "pctEl");
    __publicField(this, "silenceTimer", null);
    __publicField(this, "isDragging", false);
    __publicField(this, "dragOffset", { x: 0, y: 0 });
    this.injectStyles();
    this.el = this.buildDOM();
    this.restorePosition();
    this.bindDrag();
  }
  injectStyles() {
    if (document.getElementById("pd-styles")) return;
    const style = document.createElement("style");
    style.id = "pd-styles";
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  buildDOM() {
    const root = document.createElement("div");
    root.className = "pd-overlay pd-hidden";
    root.innerHTML = `
      <div class="pd-header">
        <span class="pd-icon">♪</span>
        <span class="pd-note">--</span>
        <span class="pd-cents in-tune">+0¢</span>
      </div>
      <div class="pd-divider"></div>
      <div class="pd-hz">-- Hz</div>
      <div class="pd-clarity-row">
        <div class="pd-clarity-track">
          <div class="pd-clarity-fill" style="width:0%"></div>
        </div>
        <span class="pd-clarity-pct">0%</span>
      </div>
    `;
    this.noteEl = root.querySelector(".pd-note");
    this.centsEl = root.querySelector(".pd-cents");
    this.hzEl = root.querySelector(".pd-hz");
    this.fillEl = root.querySelector(".pd-clarity-fill");
    this.pctEl = root.querySelector(".pd-clarity-pct");
    document.documentElement.appendChild(root);
    return root;
  }
  showLoading() {
    this.noteEl.textContent = "…";
    this.hzEl.textContent = "Loading CREPE";
    this.centsEl.textContent = "";
    this.centsEl.className = "pd-cents";
    this.fillEl.style.width = "0%";
    this.pctEl.textContent = "";
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.el.classList.remove("pd-hidden");
  }
  showListening() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.noteEl.textContent = "--";
    this.hzEl.textContent = "Listening…";
    this.centsEl.textContent = "";
    this.centsEl.className = "pd-cents";
    this.fillEl.style.width = "0%";
    this.pctEl.textContent = "";
    this.el.classList.remove("pd-hidden");
  }
  showError(reason) {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.noteEl.textContent = "!";
    this.hzEl.textContent = reason.slice(0, 56);
    this.centsEl.textContent = "";
    this.centsEl.className = "pd-cents";
    this.fillEl.style.width = "0%";
    this.pctEl.textContent = "";
    this.el.classList.remove("pd-hidden");
  }
  update(hz, clarity) {
    const { name, cents } = hzToNote(hz);
    this.noteEl.textContent = name;
    this.hzEl.textContent = hz.toFixed(1) + " Hz";
    const absC = Math.abs(cents);
    const centsStr = (cents >= 0 ? "+" : "") + cents + "¢";
    this.centsEl.textContent = centsStr;
    this.centsEl.className = "pd-cents " + (absC <= 10 ? "in-tune" : absC <= 25 ? "close" : "off");
    const pct = Math.round(clarity * 100);
    this.fillEl.style.width = pct + "%";
    this.pctEl.textContent = pct + "%";
    if (this.el.classList.contains("pd-hidden")) {
      this.el.classList.remove("pd-hidden");
    }
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => this.showSilence(), SILENCE_TIMEOUT);
  }
  showSilence() {
    this.el.classList.add("pd-hidden");
  }
  mount() {
    if (!document.documentElement.contains(this.el)) {
      document.documentElement.appendChild(this.el);
    }
  }
  destroy() {
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.el.classList.add("pd-hidden");
    setTimeout(() => this.el.remove(), 250);
  }
  restorePosition() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const { bottom, right } = JSON.parse(saved);
        this.el.style.bottom = bottom + "px";
        this.el.style.right = right + "px";
      } else {
        this.el.style.bottom = "80px";
        this.el.style.right = "16px";
      }
    } catch {
      this.el.style.bottom = "80px";
      this.el.style.right = "16px";
    }
  }
  savePosition() {
    const rect = this.el.getBoundingClientRect();
    const bottom = window.innerHeight - rect.bottom;
    const right = window.innerWidth - rect.right;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ bottom, right }));
    } catch {
    }
  }
  bindDrag() {
    this.el.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.isDragging = true;
      this.el.classList.add("pd-grabbing");
      const rect = this.el.getBoundingClientRect();
      this.dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      this.el.style.bottom = "auto";
      this.el.style.right = "auto";
      this.el.style.top = rect.top + "px";
      this.el.style.left = rect.left + "px";
    });
    document.addEventListener("mousemove", (e) => {
      if (!this.isDragging) return;
      const x = e.clientX - this.dragOffset.x;
      const y = e.clientY - this.dragOffset.y;
      const maxX = window.innerWidth - this.el.offsetWidth;
      const maxY = window.innerHeight - this.el.offsetHeight;
      this.el.style.left = Math.max(0, Math.min(x, maxX)) + "px";
      this.el.style.top = Math.max(0, Math.min(y, maxY)) + "px";
    });
    document.addEventListener("mouseup", () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.el.classList.remove("pd-grabbing");
      this.savePosition();
    });
  }
}
const CREPE_SR = 16e3;
const CREPE_FRAME = 1024;
const FRAME_INTERVAL_MS = 10;
function resampleLinear(input, sourceSR) {
  const ratio = sourceSR / CREPE_SR;
  const outputLen = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLen);
  for (let i = 0; i < outputLen; i++) {
    const pos = i * ratio;
    const lo = Math.floor(pos);
    const hi = Math.min(lo + 1, input.length - 1);
    output[i] = input[lo] + (input[hi] - input[lo]) * (pos - lo);
  }
  return output;
}
class AudioPipeline {
  constructor(overlay2, settings, onFallback) {
    __publicField(this, "audioCtx", null);
    __publicField(this, "analyser", null);
    __publicField(this, "port", null);
    __publicField(this, "running", false);
    __publicField(this, "settings");
    __publicField(this, "onFallback");
    __publicField(this, "overlay");
    __publicField(this, "videoEl", null);
    __publicField(this, "onPause", () => {
      var _a;
      return (_a = this.audioCtx) == null ? void 0 : _a.suspend();
    });
    __publicField(this, "onPlay", () => {
      var _a;
      return (_a = this.audioCtx) == null ? void 0 : _a.resume();
    });
    this.overlay = overlay2;
    this.settings = settings;
    this.onFallback = onFallback;
  }
  updateSettings(settings) {
    Object.assign(this.settings, settings);
  }
  async start(videoEl) {
    this.videoEl = videoEl;
    let stream;
    try {
      stream = videoEl.captureStream();
    } catch {
      this.onFallback();
      return false;
    }
    if (!stream || stream.getAudioTracks().length === 0) {
      this.onFallback();
      return false;
    }
    try {
      this.audioCtx = new AudioContext();
      const source = this.audioCtx.createMediaStreamSource(stream);
      const highpass = this.audioCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 80;
      highpass.Q.value = 0.7;
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 4096;
      source.connect(highpass);
      highpass.connect(this.analyser);
      videoEl.addEventListener("pause", this.onPause);
      videoEl.addEventListener("play", this.onPlay);
      if (!videoEl.paused) await this.audioCtx.resume();
      chrome.runtime.sendMessage({ type: "INIT_INFERENCE", tabId: 0 });
      this.overlay.showLoading();
      this.port = chrome.runtime.connect({ name: "audio-stream" });
      this.running = true;
      this.sendLoop();
      return true;
    } catch {
      this.onFallback();
      return false;
    }
  }
  async sendLoop() {
    while (this.running && this.audioCtx && this.analyser && this.port) {
      const raw = new Float32Array(this.analyser.fftSize);
      this.analyser.getFloatTimeDomainData(raw);
      const resampled = resampleLinear(raw, this.audioCtx.sampleRate);
      const frame = new Float32Array(CREPE_FRAME);
      if (resampled.length >= CREPE_FRAME) {
        frame.set(resampled.slice(resampled.length - CREPE_FRAME));
      } else {
        frame.set(resampled, CREPE_FRAME - resampled.length);
      }
      try {
        this.port.postMessage({
          type: "AUDIO_FRAME",
          samples: Array.from(frame)
        });
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, FRAME_INTERVAL_MS));
    }
  }
  stop() {
    var _a;
    this.running = false;
    (_a = this.port) == null ? void 0 : _a.disconnect();
    this.port = null;
    if (this.videoEl) {
      this.videoEl.removeEventListener("pause", this.onPause);
      this.videoEl.removeEventListener("play", this.onPlay);
      this.videoEl = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close();
      this.audioCtx = null;
    }
    this.analyser = null;
  }
}
let overlay = null;
let pipeline = null;
let currentSettings = { ...DEFAULT_SETTINGS };
let isActive = false;
function getVideoElement() {
  return document.querySelector("video.html5-main-video, video");
}
function waitForVideo() {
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
async function activate(settings) {
  if (isActive) await deactivate();
  currentSettings = settings;
  isActive = true;
  if (!overlay) overlay = new Overlay();
  else overlay.mount();
  const videoEl = await waitForVideo();
  pipeline = new AudioPipeline(overlay, currentSettings, () => {
    chrome.runtime.sendMessage({
      type: "NEED_STRATEGY_B",
      tabId: 0
    });
  });
  await pipeline.start(videoEl);
}
async function deactivate() {
  isActive = false;
  pipeline == null ? void 0 : pipeline.stop();
  pipeline = null;
  overlay == null ? void 0 : overlay.destroy();
  overlay = null;
}
chrome.runtime.onMessage.addListener(
  (message, _sender, sendResponse) => {
    if (message.type === "ACTIVATE") {
      activate(message.settings).then(() => sendResponse({ ok: true }));
      return true;
    }
    if (message.type === "DEACTIVATE") {
      deactivate().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (message.type === "PITCH") {
      overlay == null ? void 0 : overlay.update(message.hz, message.clarity);
    }
    if (message.type === "INFERENCE_READY") {
      overlay == null ? void 0 : overlay.showListening();
    }
    if (message.type === "INFERENCE_ERROR") {
      overlay == null ? void 0 : overlay.showError(message.reason);
    }
    if (message.type === "SETTINGS_UPDATE") {
      Object.assign(currentSettings, message.settings);
      pipeline == null ? void 0 : pipeline.updateSettings(message.settings);
    }
  }
);
let lastUrl = location.href;
const titleObserver = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    if (!location.pathname.startsWith("/watch")) {
      if (isActive) deactivate();
      return;
    }
    if (isActive) {
      pipeline == null ? void 0 : pipeline.stop();
      pipeline = null;
      if (!overlay) overlay = new Overlay();
      waitForVideo().then((videoEl) => {
        if (!isActive || !overlay) return;
        pipeline = new AudioPipeline(overlay, currentSettings, () => {
          chrome.runtime.sendMessage({
            type: "NEED_STRATEGY_B",
            tabId: 0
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
  subtree: true
});
chrome.storage.sync.get(["active", "clarityThreshold", "minPitch", "maxPitch"]).then(
  (stored) => {
    const settings = {
      active: Boolean(stored.active),
      clarityThreshold: stored.clarityThreshold ?? DEFAULT_SETTINGS.clarityThreshold,
      minPitch: stored.minPitch ?? DEFAULT_SETTINGS.minPitch,
      maxPitch: stored.maxPitch ?? DEFAULT_SETTINGS.maxPitch
    };
    if (settings.active) activate(settings);
  }
);
//# sourceMappingURL=index.ts-Dcq2H2Qc.js.map

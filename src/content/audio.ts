import type { ExtMessage } from "../types";
import type { Overlay } from "./overlay";
import type { Settings } from "../types";

const CREPE_SR = 16000;
const CREPE_FRAME = 1024;
const FRAME_INTERVAL_MS = 10;

function resampleLinear(input: Float32Array, sourceSR: number): Float32Array {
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

export class AudioPipeline {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private port: chrome.runtime.Port | null = null;
  private running = false;
  private settings: Settings;
  private onFallback: () => void;
  private overlay: Overlay;
  private videoEl: HTMLVideoElement | null = null;
  private readonly onPause = () => this.audioCtx?.suspend();
  private readonly onPlay = () => this.audioCtx?.resume();

  constructor(overlay: Overlay, settings: Settings, onFallback: () => void) {
    this.overlay = overlay;
    this.settings = settings;
    this.onFallback = onFallback;
  }

  updateSettings(settings: Partial<Settings>) {
    Object.assign(this.settings, settings);
  }

  async start(videoEl: HTMLVideoElement): Promise<boolean> {
    this.videoEl = videoEl;

    let stream: MediaStream;
    try {
      // @ts-expect-error - captureStream is not in TS types but exists in Chrome
      stream = videoEl.captureStream() as MediaStream;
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

      // Highpass at 80 Hz removes bass/kick before sending to CREPE
      const highpass = this.audioCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 80;
      highpass.Q.value = 0.7;

      // 4096 samples at ~44100 Hz → resampled to 16 kHz gives ~1483 samples,
      // enough to fill CREPE's 1024-sample input frame.
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 4096;

      source.connect(highpass);
      highpass.connect(this.analyser);
      // NOT connected to destination — no echo

      videoEl.addEventListener("pause", this.onPause);
      videoEl.addEventListener("play", this.onPlay);
      if (!videoEl.paused) await this.audioCtx.resume();

      // Ask service worker to spin up the offscreen CREPE process
      chrome.runtime.sendMessage<ExtMessage>({ type: "INIT_INFERENCE", tabId: 0 });

      this.overlay.showLoading();

      // Long-lived port keeps service worker alive during high-frequency frame sends
      this.port = chrome.runtime.connect({ name: "audio-stream" });

      this.running = true;
      this.sendLoop();
      return true;
    } catch {
      this.onFallback();
      return false;
    }
  }

  private async sendLoop() {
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
          samples: Array.from(frame),
        } satisfies ExtMessage);
      } catch {
        break;
      }

      await new Promise<void>((r) => setTimeout(r, FRAME_INTERVAL_MS));
    }
  }

  stop() {
    this.running = false;
    this.port?.disconnect();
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

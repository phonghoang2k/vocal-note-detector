import "@tensorflow/tfjs-backend-webgl";
import "@tensorflow/tfjs-backend-cpu"; // fallback if WebGL unavailable
import { loadCREPE, estimatePitch } from "../lib/crepe";
import { PitchDetector } from "pitchy";
import type { ExtMessage, Settings } from "../types";
import { DEFAULT_SETTINGS } from "../types";
import type * as tf from "@tensorflow/tfjs";

// Samples arriving via AUDIO_FRAME are pre-resampled to 16 kHz by the content script
const CREPE_SR = 16000;
const PITCH_BUFFER_SIZE = 5;
const HYSTERESIS_SEMITONES = 0.35; // 35 cents
const HYSTERESIS_CONFIRM_FRAMES = 3;
const PITCHY_MIN_CLARITY = 0.55;
const CROSSCHECK_MAX_SEMITONES = 0.9;
const FRAME_INTERVAL_MS = 10;

let model: tf.LayersModel | null = null;
let modelLoading = false;
let modelLoadError: unknown = null;
let settings: Settings = { ...DEFAULT_SETTINGS };

// Strategy B: getUserMedia capture state
let audioCtx: AudioContext | null = null;
let strategyBRunning = false;

let pitchBuffer: number[] = [];
let lastStableHz: number | null = null;
let pendingJumpHz: number | null = null;
let pendingJumpCount = 0;
const pitchyDetectors = new Map<number, PitchDetector<Float32Array>>();

function semitoneDistance(aHz: number, bHz: number): number {
  return Math.abs(12 * Math.log2(aHz / bHz));
}

function getPitchyDetector(frameSize: number): PitchDetector<Float32Array> {
  const existing = pitchyDetectors.get(frameSize);
  if (existing) return existing;
  const detector = PitchDetector.forFloat32Array(frameSize);
  pitchyDetectors.set(frameSize, detector);
  return detector;
}

function estimatePitchWithPitchy(samples: Float32Array, sampleRate: number): {
  pitch: number | null;
  clarity: number;
} {
  const detector = getPitchyDetector(samples.length);
  const [pitch, clarity] = detector.findPitch(samples, sampleRate);
  if (!Number.isFinite(pitch) || pitch <= 0) return { pitch: null, clarity };
  return { pitch, clarity };
}

function fusePitchEstimates(
  crepePitch: number | null,
  crepeConfidence: number,
  pitchyPitch: number | null,
  pitchyClarity: number
): { pitch: number | null; confidence: number } {
  if (crepePitch === null) return { pitch: null, confidence: crepeConfidence };
  if (pitchyPitch === null || pitchyClarity < PITCHY_MIN_CLARITY) {
    return { pitch: crepePitch, confidence: crepeConfidence };
  }

  const delta = semitoneDistance(crepePitch, pitchyPitch);
  if (delta <= CROSSCHECK_MAX_SEMITONES) {
    const fusedPitch = 0.75 * crepePitch + 0.25 * pitchyPitch;
    const fusedConfidence = Math.min(1, 0.8 * crepeConfidence + 0.2 * pitchyClarity);
    return { pitch: fusedPitch, confidence: fusedConfidence };
  }

  if (crepeConfidence >= pitchyClarity + 0.15) {
    return { pitch: crepePitch, confidence: crepeConfidence * 0.9 };
  }

  if (pitchyClarity >= crepeConfidence + 0.2) {
    return { pitch: pitchyPitch, confidence: pitchyClarity * 0.85 };
  }

  return { pitch: null, confidence: Math.max(crepeConfidence, pitchyClarity) };
}

function pushPitch(hz: number) {
  pitchBuffer.push(hz);
  if (pitchBuffer.length > PITCH_BUFFER_SIZE) pitchBuffer.shift();
}

function medianPitch(hzList: number[]): number {
  const sorted = [...hzList].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function resetPitchTracker() {
  pitchBuffer = [];
  lastStableHz = null;
  pendingJumpHz = null;
  pendingJumpCount = 0;
}

function emitPitch(hz: number, clarity: number) {
  chrome.runtime.sendMessage<ExtMessage>({
    type: "PITCH",
    hz,
    clarity,
  });
}

function processPitchEstimate(pitch: number | null, confidence: number) {
  if (
    pitch === null ||
    confidence <= settings.clarityThreshold ||
    pitch <= settings.minPitch ||
    pitch >= settings.maxPitch
  ) {
    return;
  }

  pushPitch(pitch);
  const smoothedHz = medianPitch(pitchBuffer);

  if (lastStableHz === null) {
    lastStableHz = smoothedHz;
    emitPitch(smoothedHz, confidence);
    return;
  }

  const jumpSemitones = semitoneDistance(smoothedHz, lastStableHz);
  if (jumpSemitones <= HYSTERESIS_SEMITONES) {
    pendingJumpHz = null;
    pendingJumpCount = 0;
    lastStableHz = smoothedHz;
    emitPitch(smoothedHz, confidence);
    return;
  }

  if (pendingJumpHz !== null && semitoneDistance(smoothedHz, pendingJumpHz) <= HYSTERESIS_SEMITONES) {
    pendingJumpHz = (pendingJumpHz + smoothedHz) * 0.5;
    pendingJumpCount += 1;
  } else {
    pendingJumpHz = smoothedHz;
    pendingJumpCount = 1;
  }

  if (pendingJumpCount >= HYSTERESIS_CONFIRM_FRAMES || confidence >= 0.9) {
    lastStableHz = pendingJumpHz;
    pendingJumpHz = null;
    pendingJumpCount = 0;
    emitPitch(lastStableHz, confidence);
    return;
  }

  emitPitch(lastStableHz, confidence);
}

function processHybridEstimate(
  samples: Float32Array,
  sampleRate: number,
  crepePitch: number | null,
  crepeConfidence: number
) {
  const { pitch: pitchyPitch, clarity: pitchyClarity } = estimatePitchWithPitchy(
    samples,
    sampleRate
  );
  const { pitch, confidence } = fusePitchEstimates(
    crepePitch,
    crepeConfidence,
    pitchyPitch,
    pitchyClarity
  );
  processPitchEstimate(pitch, confidence);
}

async function ensureModel(): Promise<tf.LayersModel> {
  if (model) return model;
  if (modelLoading) {
    // Wait until the in-progress load completes
    while (modelLoading) {
      await new Promise<void>((r) => setTimeout(r, 100));
    }
    if (model) return model;
    throw modelLoadError ?? new Error("CREPE model load failed");
  }
  modelLoading = true;
  modelLoadError = null;
  try {
    model = await loadCREPE();
  } catch (err) {
    modelLoadError = err;
    throw err;
  } finally {
    modelLoading = false;
  }
  return model;
}

// Strategy B: tab audio capture via getUserMedia
async function startStrategyB(streamId: string) {
  stopStrategyB();

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      // @ts-expect-error - Chrome-specific constraint
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId,
      },
    },
    video: false,
  });

  audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const highpass = audioCtx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 80;
  highpass.Q.value = 0.7;
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 4096;
  source.connect(highpass);
  highpass.connect(analyser);

  const m = await ensureModel();
  strategyBRunning = true;

  while (strategyBRunning && audioCtx && model) {
    try {
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);

      const { pitch, confidence } = await estimatePitch(
        samples,
        audioCtx.sampleRate,
        m
      );

      if (strategyBRunning) {
        processHybridEstimate(samples, audioCtx.sampleRate, pitch, confidence);
      }
    } catch {
      break;
    }
    await new Promise<void>((r) => setTimeout(r, FRAME_INTERVAL_MS));
  }
}

function stopStrategyB() {
  strategyBRunning = false;
  resetPitchTracker();
  if (audioCtx) {
    audioCtx.close();
    audioCtx = null;
  }
}

chrome.runtime.onMessage.addListener((message: ExtMessage) => {
  if (message.type === "CREPE_INIT") {
    // Pre-load model in background so first frame arrives to a warm model
    ensureModel()
      .then(() => {
        chrome.runtime.sendMessage<ExtMessage>({ type: "INFERENCE_READY" }).catch(() => {});
      })
      .catch((err) => {
        const reason = err instanceof Error ? err.message : "CREPE init failed";
        chrome.runtime
          .sendMessage<ExtMessage>({ type: "INFERENCE_ERROR", reason })
          .catch(() => {});
        console.error(err);
      });
    return;
  }

  if (message.type === "AUDIO_FRAME") {
    // Strategy A: content script captured audio, we run inference
    if (!model) return; // model not ready yet — discard frame
    const samples = new Float32Array(message.samples);
    estimatePitch(samples, CREPE_SR, model)
      .then(({ pitch, confidence }) => {
        processHybridEstimate(samples, CREPE_SR, pitch, confidence);
      })
      .catch(() => {});
    return;
  }

  if (message.type === "START_OFFSCREEN") {
    startStrategyB(message.streamId).catch(console.error);
    return;
  }

  if (message.type === "DEACTIVATE") {
    stopStrategyB();
    resetPitchTracker();
    return;
  }

  if (message.type === "SETTINGS_UPDATE") {
    Object.assign(settings, message.settings);
    return;
  }
});

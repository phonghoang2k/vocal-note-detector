import * as tf from "@tensorflow/tfjs";

async function preferWebGL() {
  try {
    await tf.setBackend("webgl");
    await tf.ready();
  } catch {
    await tf.setBackend("cpu");
    await tf.ready();
  }
}

const MODEL_URLS = [
  "https://cdn.jsdelivr.net/gh/ml5js/ml5-data-and-models/models/pitch-detection/crepe/model.json",
  "https://raw.githubusercontent.com/ml5js/ml5-data-and-models/main/models/pitch-detection/crepe/model.json",
];
const TARGET_SR = 16000;
const FRAME_SIZE = 1024;

// 360 frequency bins, 20 cents each, centered from ~32.7 Hz (C1) to ~1975.5 Hz (B6)
const FREQ_BINS: number[] = Array.from(
  { length: 360 },
  (_, i) => 10 * Math.pow(2, (i * 20 + 1997.3795) / 1200)
);

let cachedModel: tf.LayersModel | null = null;

export async function loadCREPE(): Promise<tf.LayersModel> {
  if (!cachedModel) {
    await preferWebGL();
    let lastError: unknown = null;
    for (const url of MODEL_URLS) {
      try {
        cachedModel = await tf.loadLayersModel(url);
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!cachedModel) {
      throw lastError ?? new Error("Failed to load CREPE model from all configured URLs");
    }
  }
  return cachedModel;
}

function resampleLinear(input: Float32Array, sourceSR: number): Float32Array {
  const ratio = sourceSR / TARGET_SR;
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

export async function estimatePitch(
  samples: Float32Array,
  sourceSR: number,
  model: tf.LayersModel
): Promise<{ pitch: number | null; confidence: number }> {
  const resampled = resampleLinear(samples, sourceSR);

  // Take the last FRAME_SIZE samples; zero-pad if shorter
  const frame = new Float32Array(FRAME_SIZE);
  if (resampled.length >= FRAME_SIZE) {
    frame.set(resampled.slice(resampled.length - FRAME_SIZE));
  } else {
    frame.set(resampled, FRAME_SIZE - resampled.length);
  }

  // Normalize: zero mean, unit std — required by CREPE
  let sum = 0;
  for (let i = 0; i < FRAME_SIZE; i++) sum += frame[i];
  const mean = sum / FRAME_SIZE;
  let sqSum = 0;
  for (let i = 0; i < FRAME_SIZE; i++) sqSum += (frame[i] - mean) ** 2;
  const std = Math.sqrt(sqSum / FRAME_SIZE);
  if (std < 1e-7) return { pitch: null, confidence: 0 };
  for (let i = 0; i < FRAME_SIZE; i++) frame[i] = (frame[i] - mean) / std;

  const input = tf.tensor2d(frame, [1, FRAME_SIZE]);
  const outputTensor = model.predict(input) as tf.Tensor;
  const probs = Array.from(await outputTensor.data()) as number[];
  input.dispose();
  outputTensor.dispose();

  const confidence = Math.max(...probs);

  // Weighted mean over frequency bins for sub-bin precision
  let weightedSum = 0;
  let totalWeight = 0;
  for (let i = 0; i < 360; i++) {
    weightedSum += probs[i] * FREQ_BINS[i];
    totalWeight += probs[i];
  }
  const pitch = totalWeight > 0 ? weightedSum / totalWeight : null;

  return { pitch, confidence };
}

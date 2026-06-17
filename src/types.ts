export interface Settings {
  clarityThreshold: number;
  minPitch: number;
  maxPitch: number;
  active: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  clarityThreshold: 0.60,
  minPitch: 80,
  maxPitch: 1050,
  active: false,
};

export type ExtMessage =
  | { type: "ACTIVATE"; settings: Settings }
  | { type: "DEACTIVATE" }
  | { type: "NEED_STRATEGY_B"; tabId: number }
  | { type: "INIT_INFERENCE"; tabId: number }
  | { type: "CREPE_INIT" }
  | { type: "INFERENCE_READY" }
  | { type: "INFERENCE_ERROR"; reason: string }
  | { type: "AUDIO_FRAME"; samples: number[] }
  | { type: "START_OFFSCREEN"; streamId: string }
  | { type: "PITCH"; hz: number; clarity: number }
  | { type: "SETTINGS_UPDATE"; settings: Partial<Settings> };

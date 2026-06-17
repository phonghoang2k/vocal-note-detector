# YouTube Pitch Detector (Chrome Extension, MV3)

Real-time vocal pitch detection overlay for YouTube watch pages.

The extension captures tab audio, runs pitch estimation in an offscreen context, and displays note + cents + confidence in a draggable overlay.

## Current detection engine

- **Primary:** TensorFlow.js **CREPE** model
- **Cross-check:** **pitchy** (McLeod Pitch Method)
- **Fusion:** CREPE is primary, pitchy is used to validate/refine unstable frames before display smoothing.

## Features

- On/off control from popup
- Adjustable:
  - Clarity threshold
  - Min/Max pitch range (note-based in popup, stored internally as Hz)
- Draggable glassmorphism overlay
- YouTube SPA-aware reinitialization (handles in-site navigation)
- Two capture strategies:
  1. Strategy A: `video.captureStream()` (fast path)
  2. Strategy B fallback: `tabCapture` stream ID + offscreen `getUserMedia`

## Installation (development)

```bash
npm install
npm run build
```

Load in Chrome:

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this repo’s `dist/` folder

For watch-mode builds:

```bash
npm run dev
```

## Scripts

```bash
npm install   # installs deps and runs prepare (icon generation)
npm run dev   # watch build -> dist/
npm run build # production build -> dist/
```

There are currently no `test` or `lint` npm scripts in this repository.

## High-level architecture

1. **Popup** (`src/popup/popup.ts`)
   - Stores settings in `chrome.storage.sync`
   - Sends `ACTIVATE` / `DEACTIVATE`
2. **Content** (`src/content/index.ts`)
   - Mounts overlay
   - Starts/stops audio pipeline
   - Handles YouTube SPA URL/title changes
3. **Audio capture** (`src/content/audio.ts`)
   - Strategy A capture via `<video>.captureStream()`
   - High-pass filter + analyser
   - Sends 16kHz frames to offscreen through long-lived runtime port
4. **Background service worker** (`src/background/service-worker.ts`)
   - Creates/tears down offscreen document
   - Relays frames and pitch/status messages
   - Runs Strategy B setup via `chrome.tabCapture.getMediaStreamId`
5. **Offscreen inference** (`src/offscreen/offscreen.ts`)
   - Loads CREPE model (`src/lib/crepe.ts`)
   - Runs CREPE + pitchy cross-check + smoothing/hysteresis
   - Emits `PITCH` updates back to content overlay

## Runtime notes

- Frame/check interval is currently **10ms** (~100 checks/sec).
- Analysis uses `AnalyserNode.fftSize = 4096`.
- Overlay silence auto-hide timeout is currently **1500ms**.

## Permissions and important wiring

- `manifest.json` must include offscreen permissions/resources and model host permissions.
- `src/offscreen/offscreen.html` must be declared in both:
  - `manifest.json` → `web_accessible_resources`
  - `vite.config.ts` → `build.rollupOptions.input.offscreen`

## Message contract

Cross-context messages are centralized in `src/types.ts` (`ExtMessage`).

If you add new behavior across popup/content/background/offscreen, update `ExtMessage` first, then wire all handlers.

## Troubleshooting

- **Stuck on “Loading CREPE”**
  - Check extension logs in Service Worker + Offscreen inspect views
  - Verify model host URLs are reachable from your environment
- **Shows “Listening…” but no notes**
  - Lower clarity threshold slightly
  - Ensure YouTube tab has audible monophonic vocals
  - Verify min/max pitch range is not too restrictive
- **Unstable note flicker**
  - Increase clarity threshold
  - Keep vocal source cleaner (less accompaniment/reverb)

## File map

- `src/lib/crepe.ts` — CREPE model loading and inference helper
- `src/offscreen/offscreen.ts` — hybrid estimator + filtering pipeline
- `src/content/overlay.ts` — visual overlay UI
- `src/content/notes.ts` — Hz → note/cents conversion
- `src/types.ts` — shared message and settings types

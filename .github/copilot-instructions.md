# Copilot instructions for this repository

## Build, test, and lint commands

```bash
npm install          # installs deps and runs prepare (icon generation)
npm run dev          # watch build into dist/
npm run build        # production build into dist/
```

Current `package.json` scripts do not define `test` or `lint`, so:

- Full test suite command: not available
- Single-test command: not available
- Lint command: not available

## High-level architecture

This is a Manifest V3 Chrome extension for real-time pitch detection on YouTube watch pages.

Primary runtime flow:

1. `src/popup/popup.ts` is the user entrypoint: toggles active state and updates detection settings in `chrome.storage.sync`.
2. `src/content/index.ts` receives `ACTIVATE`/`DEACTIVATE`, mounts `Overlay`, and starts/stops `AudioPipeline`.
3. `src/content/audio.ts` captures audio from the page video (`captureStream`) and forwards fixed 16kHz frames to offscreen inference through a long-lived runtime port.
4. `src/offscreen/offscreen.ts` loads the CREPE model (`src/lib/crepe.ts`), performs inference, and emits `PITCH` messages.
5. `src/background/service-worker.ts` manages offscreen document lifecycle, relays messages between content/offscreen, and handles Strategy B fallback setup via `tabCapture.getMediaStreamId`.

Audio capture has two strategies:

- **Strategy A (default):** content script uses `video.captureStream()`.
- **Strategy B (fallback):** service worker obtains `streamId` via `tabCapture`, offscreen document captures tab audio with `getUserMedia`.

Inference engine note:

- Treat `src/lib/crepe.ts` + `src/offscreen/offscreen.ts` as the current source of truth for pitch detection behavior: CREPE is primary and pitchy is used as a cross-check.

## Key codebase conventions

- Shared extension message contracts live in `src/types.ts` (`ExtMessage`). Add new cross-context messages there first, then wire handlers in popup/content/background/offscreen.
- Preserve startup handshake order for Strategy A: initialize offscreen/model (`INIT_INFERENCE`/`CREPE_INIT`) before relying on continuous `AUDIO_FRAME` streaming.
- Settings (`active`, `clarityThreshold`, `minPitch`, `maxPitch`) persist in `chrome.storage.sync`; overlay drag position persists separately in page `localStorage` (`pd_overlay_pos`).
- Any detection-setting change must be wired end-to-end (popup persistence, message routing, and offscreen in-memory state), not only content script state.
- Keep `AudioContext` creation activation-bound (user gesture path from popup toggle) to avoid autoplay-policy failures.
- YouTube is treated as SPA: `src/content/index.ts` re-initializes pipeline on URL/title changes instead of assuming full page reloads.
- Offscreen support depends on **both**:
  - `manifest.json` `web_accessible_resources` including `src/offscreen/offscreen.html`
  - `vite.config.ts` `build.rollupOptions.input.offscreen` entry
- Background worker uses a long-lived `chrome.runtime.connect({ name: "audio-stream" })` channel to avoid service-worker sleep during continuous frame streaming.

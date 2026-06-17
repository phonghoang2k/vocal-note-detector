# CLAUDE.md

A Chrome extension (Manifest V3) that detects the singer's pitch in real-time from a YouTube video and displays it as a glassmorphism overlay on the player.

## Stack

- **TypeScript** + **Vite** + **@crxjs/vite-plugin** (MV3, HMR)
- **TensorFlow.js CREPE** as primary pitch model with **pitchy** (McLeod Pitch Method) cross-check
- Vanilla DOM + CSS (no framework) for content script UI

## Commands

```bash
npm install          # install deps (also generates PNG icons via prepare script)
npm run dev          # watch build → dist/ (load-unpacked during dev)
npm run build        # production build → dist/
```

Load `dist/` via `chrome://extensions` → "Load unpacked".

## Architecture

```
src/
├── types.ts                      # ExtMessage union + Settings + defaults
├── content/
│   ├── index.ts                  # Mounts overlay; ACTIVATE/DEACTIVATE; SPA nav
│   ├── audio.ts                  # Strategy A: captureStream() → pitchy rAF loop
│   ├── overlay.ts                # Glassmorphism floating pitch display (draggable)
│   └── notes.ts                  # Hz → MIDI note name + cents deviation
├── popup/
│   ├── popup.html/ts/css         # Toggle + clarity slider + pitch range inputs
├── offscreen/
│   ├── offscreen.html/ts         # Strategy B: getUserMedia(streamId) → pitchy → postMessage
└── background/
    └── service-worker.ts         # tabCapture.getMediaStreamId; offscreen doc lifecycle; PITCH relay
```

## Two-Strategy Audio Capture

| Strategy | How | When |
|----------|-----|------|
| A (primary) | `video.captureStream()` directly in content script | Fast path, most YouTube videos |
| B (fallback) | `tabCapture.getMediaStreamId` → offscreen document → `getUserMedia` | SecurityError or empty audio tracks from A |

Fallback trigger: content script sends `NEED_STRATEGY_B` → service worker calls `getMediaStreamId` → creates offscreen document → offscreen runs pitchy and relays `PITCH` messages back through service worker → content script → overlay.

## Key Design Decisions

- AudioContext created only on popup toggle click (user gesture satisfies autoplay policy)
- Overlay not connected to AudioContext destination (no echo)
- Video pause/play events suspend/resume AudioContext (saves CPU)
- YouTube SPA navigation handled via `MutationObserver` on `<title>`
- Overlay drag position persisted in `localStorage` (not chrome.storage — tab-local)
- Settings (clarityThreshold, minPitch, maxPitch, active) persisted in `chrome.storage.sync`

## Detection Parameters

| Parameter | Default | Notes |
|-----------|---------|-------|
| `clarityThreshold` | 0.85 | NSDF peak value; rejects noise |
| `minPitch` | 60 Hz | Skips sub-bass |
| `maxPitch` | 1200 Hz | Above typical singing range |
| `fftSize` | 2048 | ~46ms at 44.1kHz |

## Known Issues / Gotchas

- `@crxjs/vite-plugin@2.0.0-beta.26` — beta but stable for this use case
- Offscreen HTML must be in both `web_accessible_resources` (manifest) AND as a rollup input (vite.config.ts) for CRXJS to correctly transform the script reference
- `allowScripts` for `esbuild` is set in package.json (required by npm)

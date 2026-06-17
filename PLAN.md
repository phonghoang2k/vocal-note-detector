# Chrome Extension: YouTube Real-Time Pitch Detector

## Overview

A Chrome extension that captures audio from a playing YouTube video and displays the singer's detected pitch in real time as an overlay on the player, powered by [pitchy](https://github.com/ianprime0509/pitchy) (McLeod Pitch Method).

---

## Tech Stack

| Layer | Choice | Reason |
|-------|--------|--------|
| Language | TypeScript | Type safety for audio buffer types |
| Build | Vite + `@crxjs/vite-plugin@2.0.0-beta.26` | MV3 support, HMR, handles content script bundling |
| Pitch detection | `pitchy@4.1.0` (npm) | McLeod Pitch Method, zero dependencies |
| UI | Vanilla DOM + CSS | No framework overhead in content script |
| Manifest | V3 | Current Chrome standard |

---

## Activation Model

**The extension is off by default. The user must click the popup toggle to start detection.**

This is intentional:
- Avoids consuming CPU/audio resources on every YouTube video automatically.
- The popup click is a user gesture — it satisfies Chrome's `AudioContext` autoplay policy without any extra workaround.
- Keeps the content script lightweight at page load (only mounts the overlay DOM; no audio work until activated).

State is persisted in `chrome.storage.sync` so the toggle preference survives across navigations.

---

## Audio Capture Strategy

Two strategies are attempted in order. Both produce the same `MediaStream` interface, so the rest of the pipeline (AnalyserNode → pitchy) is identical for both.

### Strategy A — `captureStream()` (primary)

Called directly in the content script once the user activates via popup:

```ts
const stream = videoElement.captureStream();
```

Content scripts share the page DOM, so they can call `captureStream()` on the `<video>` element. This does **not** carry the CORS canvas-taint restriction. Expected to work on YouTube; confirmed only at runtime.

### Strategy B — `chrome.tabCapture` (fallback)

If strategy A throws a `SecurityError`, the pipeline falls back to tab-level audio capture using the MV3-idiomatic flow:

```
Popup (user gesture)
  └─► chrome.tabCapture.getMediaStreamId({ targetTabId })
        └─► sends streamId to Offscreen Document
              └─► navigator.mediaDevices.getUserMedia({
                    audio: { mandatory: {
                      chromeMediaSource: "tab",
                      chromeMediaSourceId: streamId
                    }}
                  })
                    └─► MediaStream → AnalyserNode → pitchy
                          └─► pitch results via chrome.runtime.sendMessage
                                └─► Content Script → overlay.update()
```

Key points:
- `chrome.tabCapture.getMediaStreamId()` is called from the **popup** (requires user gesture, available in MV3).
- The actual capture and audio processing happen in an **Offscreen Document** (a hidden extension page that persists even after the popup closes).
- Offscreen Document runs the pitchy rAF loop and sends `{ hz, clarity }` messages to the content script via the service worker.
- Requires `"tabCapture"` and `"offscreen"` permissions in the manifest.

---

## Architecture

```
pitch-detector/
├── manifest.json
├── vite.config.ts             # crx({ manifest }) + rollupOptions.input for offscreen.html
├── src/
│   ├── types.ts               # ExtMessage union type + Settings interface + DEFAULT_SETTINGS
│   ├── content/
│   │   ├── index.ts           # Mounts overlay; ACTIVATE/DEACTIVATE; SPA nav via MutationObserver
│   │   ├── audio.ts           # Strategy A: captureStream() → AnalyserNode → pitchy rAF loop
│   │   ├── overlay.ts         # Glassmorphism overlay on document.documentElement (not player div)
│   │   └── notes.ts           # Hz → MIDI note name (sharps) + cents deviation
│   ├── popup/
│   │   ├── popup.html
│   │   ├── popup.ts           # Toggle + clarity slider + pitch range; chrome.tabs.sendMessage
│   │   └── popup.css
│   ├── offscreen/
│   │   ├── offscreen.html     # Must also be a rollup input in vite.config.ts (CRXJS requirement)
│   │   └── offscreen.ts       # Strategy B: getUserMedia(streamId) → pitchy → chrome.runtime.sendMessage PITCH
│   └── background/
│       └── service-worker.ts  # tabCapture.getMediaStreamId; offscreen lifecycle; PITCH relay; badge
├── scripts/
│   └── gen-icons.mjs          # Runs via npm prepare — generates public/icons/*.png
├── public/
│   └── icons/                 # icon16.png, icon48.png, icon128.png (generated)
├── package.json
└── tsconfig.json
```

---

## McLeod Pitch Method (Algorithm Reference)

Based on [sevagh/pitch-detection — McLeod README](https://github.com/sevagh/pitch-detection/blob/master/misc/mcleod/README.md) and the paper *"A Smarter Way to Find Pitch"* by McLeod & Wyvill.

### Why not plain autocorrelation?

Standard autocorrelation picks the **first** large peak, which is often an overtone rather than the fundamental. MPM fixes this through normalization and smarter peak picking.

### Step-by-step

**1. Squared Difference Function (SDF)**

```
d(τ) = Σ (x[j] - x[j+τ])²
     = 2·r(0) - 2·r(τ)
```
where `r(τ)` is the autocorrelation at lag `τ`. Measures dissimilarity between the signal and a shifted copy.

**2. Normalized SDF (NSDF)**

```
n(τ) = 1 - d(τ) / (2·r(0))
     = r(τ) / r(0)
```
Normalizes to `[-1, +1]`. A value near `+1` means the signal is near-identical at that lag — strong periodicity. This is the **clarity** value `pitchy` returns.

**3. Key maxima selection**

- Find all local maxima of `n(τ)` that are **positive** (above zero-crossing after the first trough).
- Apply a threshold `k` (default `0.93`) — keep only maxima `≥ k × global_max`.
- Select the **smallest lag** among qualifying maxima. This avoids octave errors by preferring the fundamental over harmonics.

**4. Parabolic interpolation**

Refines the integer lag to sub-sample precision:

```
τ_refined = τ + (n(τ+1) - n(τ-1)) / (2·(2·n(τ) - n(τ-1) - n(τ+1)))
```

**5. Frequency**

```
pitch (Hz) = sampleRate / τ_refined
```

### Why this matters for our implementation

| Parameter | Effect |
|-----------|--------|
| Buffer size (2048) | Minimum detectable freq = `44100/2048 ≈ 21 Hz` — fine for voice |
| `clarityThreshold = 0.85` | NSDF peak value; rejects noise/silence without missing breathy tones |
| `minPitch = 60 Hz` | Skips sub-bass rumble that passes clarity but isn't vocal |
| Parabolic interpolation | Gives ~0.1 Hz accuracy at 44.1kHz/2048 — enough for tuner-level display |

`pitchy` implements all of the above internally; our code only needs to feed it the correct buffer and interpret the returned `[hz, clarity]` pair.

---

## Resolved Design Decisions

| # | Question | Decision |
|---|----------|----------|
| 1 | Strategy A silent failure | After `captureStream()`, check `stream.getAudioTracks().length === 0`; treat as fallback signal alongside `SecurityError` |
| 2 | Overlay position persistence | Save dragged position to `localStorage` (tab-local, not synced) — `chrome.storage` is async; position restore happens synchronously in `Overlay` constructor |
| 3 | Sharps vs flats | Use sharps (`C#`, `F#`) — standard convention in tuner UIs |
| 4 | Paused video behavior | `video.pause/play` events call `audioCtx.suspend()/resume()`; rAF loop stops while paused |
| 5 | Visual style | Glassmorphism dark card — see Overlay UI section |

---

## Core Audio Pipeline

Once a `MediaStream` is obtained (via either strategy), the pipeline is the same:

### Step 1 — Wait for video element

The content script uses a `MutationObserver` on `document.body` to detect the `<video>` element rather than polling with `setTimeout`. The selector `video.html5-main-video, video` is used — the class-specific variant targets YouTube's main player, the bare `video` fallback handles edge cases:

```ts
function waitForVideo(): Promise<HTMLVideoElement> {
  return new Promise((resolve) => {
    const el = document.querySelector("video.html5-main-video, video");
    if (el) return resolve(el as HTMLVideoElement);
    const observer = new MutationObserver(() => { /* ... */ });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}
```

### Step 2 — Capture and validate the stream

```ts
// @ts-expect-error - captureStream not in TS types but exists in Chrome
stream = videoEl.captureStream() as MediaStream;
// Empty audio tracks = silent fallback trigger, same as SecurityError
if (!stream || stream.getAudioTracks().length === 0) { onFallback(); return false; }
```

### Step 2b — Pause/resume lifecycle

```ts
videoEl.addEventListener("pause", () => audioCtx?.suspend());
videoEl.addEventListener("play",  () => audioCtx?.resume());
if (!videoEl.paused) await audioCtx.resume(); // resume immediately if playing
```

### Step 3 — Create AudioContext and connect nodes

The `AudioContext` is created inside `AudioPipeline.start()`, which is only called after the user activates from the popup — satisfying Chrome's autoplay policy:

```ts
this.audioCtx = new AudioContext();
const source = this.audioCtx.createMediaStreamSource(stream);
```

### Step 2 — Feed into an AnalyserNode

```ts
const analyser = audioCtx.createAnalyser();
analyser.fftSize = 2048;
source.connect(analyser);
// NOT connected to destination — avoids echo

const buffer = new Float32Array(analyser.fftSize);
```

### Step 3 — Run pitchy in a rAF loop

```ts
import { PitchDetector } from "pitchy";

const detector = PitchDetector.forFloat32Array(analyser.fftSize);

function tick() {
  analyser.getFloatTimeDomainData(buffer);
  const [pitch, clarity] = detector.findPitch(buffer, audioCtx.sampleRate);

  if (clarity > CLARITY_THRESHOLD && pitch > MIN_PITCH && pitch < MAX_PITCH) {
    overlay.update(pitch, clarity);   // or postMessage for offscreen path
  }

  requestAnimationFrame(tick);
}
```

For Strategy B (offscreen), `overlay.update()` is replaced by `chrome.runtime.sendMessage({ type: "PITCH", hz: pitch, clarity })`, which the service worker forwards to the content script.

---

## Detection Parameters

| Parameter | Default | Purpose |
|-----------|---------|---------|
| `analyser.fftSize` | `2048` | Buffer size (~46ms at 44.1kHz) |
| `CLARITY_THRESHOLD` | `0.85` | Suppress noise/silence |
| `MIN_PITCH` | `60 Hz` | Below typical singing range |
| `MAX_PITCH` | `1200 Hz` | Above typical singing range |
| rAF loop | ~60fps | Smooth real-time display |

---

## Note Conversion (`notes.ts`)

Convert Hz → MIDI note → note name (sharps) + octave + cents deviation:

```ts
// Sharps convention: C# not Db, F# not Gb, etc.
const NAMES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];

export function hzToNote(hz: number): { name: string; cents: number } {
  const midi = 12 * Math.log2(hz / 440) + 69;
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const octave = Math.floor(rounded / 12) - 1;
  const name = NAMES[((rounded % 12) + 12) % 12] + octave;
  return { name, cents };
}
```

The `((rounded % 12) + 12) % 12` guard handles negative MIDI values for very low pitches without producing a negative index.

---

## Overlay UI (`overlay.ts`)

### Visual Style — Glassmorphism Dark Card

```
┌──────────────────────────────┐
│  ♪  A4        +12¢           │  ← large note name + cents chip
│  ─────────────────────────   │  ← thin separator
│  440.2 Hz                    │  ← secondary Hz label
│  ████████████░░░░  85%       │  ← gradient clarity bar
└──────────────────────────────┘
```

**Appearance:**
- Background: `rgba(10, 10, 20, 0.55)` with `backdrop-filter: blur(16px) saturate(160%)`
- Border: `1px solid rgba(255, 255, 255, 0.12)` — subtle glass edge
- Border radius: `12px`; box shadow: `0 8px 32px rgba(0,0,0,0.4)`
- Width: fixed `180px`; padding: `12px 16px`

**Typography:**
- Note name (`A4`): `32px`, `font-weight: 800`, `letter-spacing: -1px`, white
- Cents chip (`+12¢`): `13px` pill badge — green (`#4ade80`) for in-tune (|cents| ≤ 10), amber (`#fbbf24`) for close (≤ 25), red (`#f87171`) for off
- Hz label: `11px`, `opacity: 0.45`, monospace
- Font family: `'Inter', system-ui, sans-serif`

**Clarity bar:**
- Height: `4px`, border-radius: `2px`
- Fill: gradient `#4ade80 → #22d3ee` (green to cyan)
- Track: `rgba(255,255,255,0.1)`
- Transitions: `width 80ms ease-out`

**Behaviour:**
- Fades in (`opacity 0`, `scale(0.94) translateY(4px)` → visible) when pitch detected; fades out after 300ms of silence
- Appended to `document.documentElement` (not the player div) — survives YouTube's player DOM replacements during SPA navigation
- Draggable; switches from `bottom/right` anchor to `top/left` during drag for free positioning; saves `{bottom, right}` to `localStorage` on mouseup
- Default position: `bottom: 80px; right: 16px` — clear of YouTube's progress bar at the bottom edge

---

## Popup (`popup/`)

Simple settings panel:

- **On/Off toggle** — the primary activation gesture; starts the audio pipeline on first click
  - On: sends `ACTIVATE` message to content script; tries Strategy A, falls back to B if it throws
  - Off: sends `DEACTIVATE`; suspends AudioContext (Strategy A) or tears down offscreen doc (Strategy B)
- **Clarity threshold** slider (0.7 – 0.95)
- **Min/Max pitch** range inputs
- Detection settings persisted via `chrome.storage.sync`
- Overlay drag position persisted via `chrome.storage.local` (tab-scoped, not synced across devices)

---

## Manifest V3 (`manifest.json`)

```json
{
  "manifest_version": 3,
  "name": "YouTube Pitch Detector",
  "version": "1.0.0",
  "permissions": ["storage", "tabCapture", "offscreen"],
  "host_permissions": ["*://*.youtube.com/*"],
  "content_scripts": [{
    "matches": ["*://*.youtube.com/watch*"],
    "js": ["src/content/index.ts"],
    "run_at": "document_idle"
  }],
  "action": {
    "default_popup": "src/popup/popup.html",
    "default_icon": { "16": "public/icons/icon16.png", "48": "public/icons/icon48.png", "128": "public/icons/icon128.png" }
  },
  "background": {
    "service_worker": "src/background/service-worker.ts",
    "type": "module"
  },
  "web_accessible_resources": [{
    "resources": ["src/offscreen/offscreen.html"],
    "matches": ["<all_urls>"]
  }]
}
```

`tabCapture` — required for Strategy B stream ID acquisition.  
`offscreen` — required to create the hidden audio-processing document in MV3.  
`web_accessible_resources` — CRXJS requires `offscreen.html` declared here **and** as a `rollupOptions.input` in `vite.config.ts` to correctly transform its script reference.

Note: `"tabs"` permission is **not** needed — `chrome.tabs.query({ active, currentWindow })` and `chrome.tabs.sendMessage` both work without it in MV3.

---

## YouTube SPA Navigation

YouTube is a single-page app — navigating between videos does not reload the page. `index.ts` must handle this:

1. On load, observe `document.title` changes via `MutationObserver` on `<title>`
2. On navigation to a `/watch` URL: tear down old AudioContext, re-query the new `<video>` element, reinitialize the pipeline
3. On navigation away from `/watch`: suspend and hide overlay

---

## Key Technical Challenges

| Challenge | Approach |
|-----------|----------|
| Cross-origin audio | Strategy A: `captureStream()` + empty-track check; Strategy B: `tabCapture` on `SecurityError` or empty stream |
| AudioContext autoplay policy | Solved naturally — `AudioContext` created only inside `AudioPipeline.start()`, called after popup toggle |
| Strategy B: stream can't cross process boundary | `getMediaStreamId()` produces a serializable ID; offscreen doc reconstructs via `getUserMedia` with `chromeMediaSource: "tab"` |
| Strategy B: popup closes | Offscreen document persists after popup closes; popup only acquires the stream ID |
| Idle CPU while video paused | `video.pause/play` events call `audioCtx.suspend()/resume()`; checks `videoEl.paused` on start |
| YouTube SPA routing | `MutationObserver` on `<title>` + URL check; pipeline torn down and reinitiated on each `/watch` navigation |
| Video element timing | `MutationObserver` on `document.body` waits for `video.html5-main-video` to appear |
| Overlay position persistence | `localStorage` (synchronous, tab-local); saved on `mouseup` after drag, restored in constructor |
| CRXJS + offscreen doc | `offscreen.html` must be in both `web_accessible_resources` (manifest) and `rollupOptions.input` (vite.config.ts) |
| `esbuild` native binary | `allowScripts: { "esbuild@0.21.5": true }` required in `package.json` for npm to run its postinstall |

---

## Implementation Phases

### Phase 1 — Foundation ✅
- [x] Scaffold: Vite + `@crxjs/vite-plugin@2.0.0-beta.26`, `pitchy@4.1.0`, `@types/chrome`
- [x] `manifest.json` with `tabCapture`, `offscreen`, `storage` permissions + `web_accessible_resources`
- [x] `src/types.ts`: `ExtMessage` union, `Settings` interface, `DEFAULT_SETTINGS`
- [x] Popup with on/off toggle UI

### Phase 2 — Strategy A: captureStream pipeline ✅
- [x] `audio.ts`: `captureStream()` + empty-track check → AnalyserNode → pitchy rAF loop
- [x] `notes.ts`: Hz → sharps note name + cents (with negative MIDI guard)
- [x] Popup toggle sends `ACTIVATE`/`DEACTIVATE` to content script via `chrome.tabs.sendMessage`
- [x] Pause/play events suspend/resume AudioContext

### Phase 3 — Overlay UI ✅
- [x] `overlay.ts`: glassmorphism card appended to `document.documentElement`
- [x] Note name (34px bold), color-coded cents chip, Hz monospace, gradient clarity bar
- [x] Fade in/out with scale transform (220ms ease); 300ms silence timeout
- [x] Draggable with `bottom/right` → `top/left` anchor swap; position saved to `localStorage`

### Phase 4 — Strategy B: tabCapture fallback ✅
- [x] `offscreen.html` + `offscreen.ts`: `getUserMedia(streamId)` → pitchy → `PITCH` messages
- [x] `service-worker.ts`: `getMediaStreamId` → create offscreen doc → relay `PITCH` → badge
- [x] Content script triggers `NEED_STRATEGY_B` on `AudioPipeline` fallback callback
- [x] `SETTINGS_UPDATE` forwarded to offscreen doc; `DEACTIVATE` closes offscreen doc

### Phase 5 — Polish ✅
- [x] YouTube SPA navigation: `MutationObserver` on `<title>`, teardown + reinit on `/watch`
- [x] Extension badge: green `ON` / empty via `chrome.storage.onChanged`
- [x] Settings persisted in `chrome.storage.sync`; restored on popup open and page load
- [x] Icon generation via `scripts/gen-icons.mjs` (runs on `npm install` via `prepare`)
- [ ] Production build verification + Chrome Web Store packaging

---

## Commands

```bash
npm install          # install deps + auto-generates public/icons/*.png via prepare script
npm run dev          # watch build → dist/ (reload extension after each change)
npm run build        # production build → dist/
```

Load the `dist/` folder via `chrome://extensions` → "Load unpacked" during development.

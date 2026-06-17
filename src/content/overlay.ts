import { hzToNote } from "./notes";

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

export class Overlay {
  private el: HTMLDivElement;
  private noteEl: HTMLSpanElement;
  private centsEl: HTMLSpanElement;
  private hzEl: HTMLDivElement;
  private fillEl: HTMLDivElement;
  private pctEl: HTMLSpanElement;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private isDragging = false;
  private dragOffset = { x: 0, y: 0 };

  constructor() {
    this.injectStyles();
    this.el = this.buildDOM();
    this.restorePosition();
    this.bindDrag();
  }

  private injectStyles() {
    if (document.getElementById("pd-styles")) return;
    const style = document.createElement("style");
    style.id = "pd-styles";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  private buildDOM(): HTMLDivElement {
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

    this.noteEl = root.querySelector(".pd-note")!;
    this.centsEl = root.querySelector(".pd-cents")!;
    this.hzEl = root.querySelector(".pd-hz")!;
    this.fillEl = root.querySelector(".pd-clarity-fill")!;
    this.pctEl = root.querySelector(".pd-clarity-pct")!;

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

  showError(reason: string) {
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

  update(hz: number, clarity: number) {
    const { name, cents } = hzToNote(hz);

    this.noteEl.textContent = name;
    this.hzEl.textContent = hz.toFixed(1) + " Hz";

    const absC = Math.abs(cents);
    const centsStr = (cents >= 0 ? "+" : "") + cents + "¢";
    this.centsEl.textContent = centsStr;
    this.centsEl.className =
      "pd-cents " + (absC <= 10 ? "in-tune" : absC <= 25 ? "close" : "off");

    const pct = Math.round(clarity * 100);
    this.fillEl.style.width = pct + "%";
    this.pctEl.textContent = pct + "%";

    if (this.el.classList.contains("pd-hidden")) {
      this.el.classList.remove("pd-hidden");
    }

    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => this.showSilence(), SILENCE_TIMEOUT);
  }

  private showSilence() {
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

  private restorePosition() {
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

  private savePosition() {
    const rect = this.el.getBoundingClientRect();
    const bottom = window.innerHeight - rect.bottom;
    const right = window.innerWidth - rect.right;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ bottom, right }));
    } catch {
      // storage unavailable
    }
  }

  private bindDrag() {
    this.el.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.isDragging = true;
      this.el.classList.add("pd-grabbing");

      const rect = this.el.getBoundingClientRect();
      this.dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };

      // Switch to top/left positioning for free drag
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

/* ══════════════════════════════════════════════════════════════════
   popup.js — AutoHighlight Chrome Extension
   Manages: server health check, URL input, job submission,
   polling, progress display, and result playback.
══════════════════════════════════════════════════════════════════ */

const API_BASE = "http://localhost:8000";
const POLL_MS  = 2500;

// ── DOM refs ─────────────────────────────────────────────────────────────────
const urlInput      = document.getElementById("urlInput");
const pasteBtn      = document.getElementById("pasteBtn");
const maxMinSlider  = document.getElementById("maxMinutes");
const maxMinVal     = document.getElementById("maxMinutesVal");
const generateBtn   = document.getElementById("generateBtn");

const inputCard     = document.getElementById("inputCard");
const progressCard  = document.getElementById("progressCard");
const resultCard    = document.getElementById("resultCard");
const errorCard     = document.getElementById("errorCard");

const progressFill  = document.getElementById("progressFill");
const progressPct   = document.getElementById("progressPct");
const progressTitle = document.getElementById("progressTitle");
const progressSub   = document.getElementById("progressSub");
const stageItems    = document.querySelectorAll(".stage");

const resultMeta    = document.getElementById("resultMeta");
const resultVideo   = document.getElementById("resultVideo");
const downloadBtn   = document.getElementById("downloadBtn");
const newJobBtn     = document.getElementById("newJobBtn");
const segmentsList  = document.getElementById("segmentsList");
const errorMsg      = document.getElementById("errorMsg");
const retryBtn      = document.getElementById("retryBtn");
const serverBadge   = document.getElementById("serverBadge");
const serverLabel   = serverBadge.querySelector(".server-label");

let pollTimer   = null;
let _jobMaxSec  = 480; // captures slider value when job starts (default 8 min)

// ── Server health ─────────────────────────────────────────────────────────────
async function checkHealth() {
  try {
    const r = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(3000) });
    if (r.ok) {
      serverBadge.className = "server-badge online";
      serverLabel.textContent = "Server Online";
      generateBtn.disabled = !urlInput.value.trim();
      return true;
    }
  } catch { /* server offline */ }
  serverBadge.className = "server-badge offline";
  serverLabel.textContent = "Server Offline";
  generateBtn.disabled = true;
  return false;
}

checkHealth();
setInterval(checkHealth, 10000);

// ── URL input validation ──────────────────────────────────────────────────────
urlInput.addEventListener("input", () => {
  const ok = urlInput.value.trim().length > 10;
  generateBtn.disabled = !ok || serverBadge.classList.contains("offline");
});

pasteBtn.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    urlInput.value = text.trim();
    urlInput.dispatchEvent(new Event("input"));
  } catch { /* permission denied */ }
});

maxMinSlider.addEventListener("input", () => {
  maxMinVal.textContent = `${maxMinSlider.value} min`;
});

// ── Auto-fill active tab URL ──────────────────────────────────────────────────
if (typeof chrome !== "undefined" && chrome.tabs) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const url = tabs[0]?.url || "";
    if (url.includes("youtube.com") || url.includes("youtu.be")) {
      urlInput.value = url;
      urlInput.dispatchEvent(new Event("input"));
    }
  });
}

// ── UI state helpers ──────────────────────────────────────────────────────────
function showOnly(card) {
  [inputCard, progressCard, resultCard, errorCard].forEach(c => c.classList.add("hidden"));
  card.classList.remove("hidden");
}

function setProgress(pct, title, sub) {
  progressFill.style.width = pct + "%";
  progressPct.textContent  = pct + "%";
  if (title) progressTitle.textContent = title;
  if (sub)   progressSub.textContent   = sub;
}

function updateStages(pct) {
  // Each of 8 stages = 12.5% each
  stageItems.forEach((el, idx) => {
    const stageThreshold = ((idx + 1) / 8) * 100;
    const stagePrev      = (idx / 8) * 100;
    el.classList.remove("active", "done");
    if (pct >= stageThreshold) {
      el.classList.add("done");
    } else if (pct >= stagePrev) {
      el.classList.add("active");
    }
  });
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// ── Generate ──────────────────────────────────────────────────────────────────
generateBtn.addEventListener("click", async () => {
  const url = urlInput.value.trim();
  if (!url) return;

  const ok = await checkHealth();
  if (!ok) {
    showError("Backend server is not running.\n\nPlease run start_server.bat and try again.");
    return;
  }

  if (pollTimer) clearInterval(pollTimer);

  // Capture user's budget choice for later use in showResult()
  _jobMaxSec = parseInt(maxMinSlider.value) * 60;

  showOnly(progressCard);
  setProgress(0, "Starting pipeline…", "Sending request to backend");
  updateStages(0);

  let jobId = null;
  try {
    const resp = await fetch(`${API_BASE}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, max_minutes: parseInt(maxMinSlider.value) })
    });
    if (!resp.ok) throw new Error(`Server error ${resp.status}`);
    const data = await resp.json();
    jobId = data.job_id;
  } catch (err) {
    showError(`Failed to start job:\n${err.message}`);
    return;
  }

  // Poll for status
  pollTimer = setInterval(() => pollStatus(jobId), POLL_MS);
});

async function pollStatus(jobId) {
  try {
    const resp = await fetch(`${API_BASE}/api/status/${jobId}`);
    if (!resp.ok) return;
    const data = await resp.json();

    setProgress(data.progress, data.message, "");
    updateStages(data.progress);

    if (data.status === "done") {
      clearInterval(pollTimer);
      showResult(data);
    } else if (data.status === "error") {
      clearInterval(pollTimer);
      showError(data.error || "Unknown pipeline error.");
    }
  } catch { /* network blip — keep polling */ }
}

// ── Goal detection (mirrors pipeline GOAL_PHRASES) ───────────────────────────
const GOAL_PHRASES = [
  "what a goal", "back of the net", "into the net", "it's a goal",
  "what a pass", "and he scored", "scored it", " scored", "goal!", "goaaaal"
];
function isGoalSegment(text) {
  if (!text || !text.trim()) return false;
  const t = text.toLowerCase();
  return GOAL_PHRASES.some(ph => t.includes(ph));
}

// ── Result ────────────────────────────────────────────────────────────────────
function showResult(data) {
  showOnly(resultCard);

  const videoUrl = `${API_BASE}${data.video_url}`;
  resultVideo.src = videoUrl;
  downloadBtn.href = videoUrl;

  const segments  = data.segments || [];
  const budgetSec = data.budget_sec || 0;
  const maxSec    = _jobMaxSec || 480;

  // ── Meta line ──────────────────────────────────────────────────────────────
  const budgetMin = (budgetSec / 60).toFixed(1);
  const goalCount = segments.filter(s => isGoalSegment(s.text)).length;
  resultMeta.textContent =
    `${segments.length} moments · ${goalCount} goal${goalCount !== 1 ? "s" : ""} · ${budgetMin} min`;

  // ── Budget bar ─────────────────────────────────────────────────────────────
  const pct = Math.min(100, Math.round((budgetSec / maxSec) * 100));
  const budgetFill   = document.getElementById("budgetFill");
  const budgetValue  = document.getElementById("budgetValue");
  const budgetLegend = document.getElementById("budgetLegend");

  budgetFill.style.width = pct + "%";
  budgetFill.classList.toggle("warn", pct >= 75 && pct < 95);
  budgetFill.classList.toggle("full", pct >= 95);
  budgetValue.textContent  = `${budgetMin} / ${(maxSec/60).toFixed(0)} min  (${pct}%)`;
  budgetLegend.textContent = `${segments.length} moment${segments.length !== 1 ? "s" : ""} selected`;

  // ── Assembly timeline ──────────────────────────────────────────────────────
  const assemblyStrip = document.getElementById("assemblyStrip");
  assemblyStrip.innerHTML = "";

  if (segments.length > 0) {
    // Estimate total video duration from last segment end + small padding
    const totalSec = (segments[segments.length - 1].end || 60) * 1.05;
    const firstSeg = segments[0];
    // Intro block (0 → first segment start)
    const introEnd = firstSeg ? firstSeg.start : 0;
    if (introEnd > 0) {
      const introBlock = document.createElement("div");
      introBlock.className = "assembly-block intro";
      introBlock.style.flexBasis = ((introEnd / totalSec) * 100).toFixed(2) + "%";
      introBlock.title = `Intro: 0:00 → ${formatTime(introEnd)}`;
      const lbl = document.createElement("span");
      lbl.className = "block-label";
      // Only show label if wide enough
      lbl.textContent = ((introEnd / totalSec) > 0.07) ? "INTRO" : "";
      introBlock.appendChild(lbl);
      assemblyStrip.appendChild(introBlock);
    }

    segments.forEach((seg, i) => {
      const isGoal = isGoalSegment(seg.text);
      const dur    = (seg.end - seg.start) || 5;

      // Gap block between previous and this segment
      if (i > 0) {
        const gapStart = segments[i-1].end;
        const gapDur   = seg.start - gapStart;
        if (gapDur > 0) {
          const gapBlock = document.createElement("div");
          gapBlock.className = "assembly-block intro";
          gapBlock.style.flexBasis = ((gapDur / totalSec) * 100).toFixed(2) + "%";
          gapBlock.title = `Gap: ${formatTime(gapStart)} → ${formatTime(seg.start)}`;
          assemblyStrip.appendChild(gapBlock);
        }
      }

      const block = document.createElement("div");
      block.className = `assembly-block ${isGoal ? "goal" : "highlight"}`;
      block.style.flexBasis = ((dur / totalSec) * 100).toFixed(2) + "%";
      block.title = `${isGoal ? "🎯 Goal" : "🎬 Highlight"}: ${formatTime(seg.start)} → ${formatTime(seg.end)} · ${(seg.prob*100).toFixed(0)}%`;
      block.addEventListener("click", () => { resultVideo.currentTime = seg.start; resultVideo.play(); });
      const lbl = document.createElement("span");
      lbl.className = "block-label";
      lbl.textContent = (dur / totalSec) > 0.05 ? (isGoal ? "⚽" : "★") : "";
      block.appendChild(lbl);
      assemblyStrip.appendChild(block);
    });
  }

  // ── Segment rows ───────────────────────────────────────────────────────────
  segmentsList.innerHTML = "";
  segments.forEach((seg) => {
    const isGoal = isGoalSegment(seg.text);
    const div = document.createElement("div");
    div.className = `segment-item${isGoal ? " is-goal" : ""}`;
    div.innerHTML = `
      <span class="seg-time">${formatTime(seg.start)} → ${formatTime(seg.end)}</span>
      <span class="seg-prob">${(seg.prob * 100).toFixed(0)}%</span>
      <span class="seg-type ${isGoal ? "goal" : "highlight"}">${isGoal ? "🎯 Goal" : "🎬 Clip"}</span>
      <span class="seg-text">${seg.text || "—"}</span>
    `;
    div.addEventListener("click", () => {
      resultVideo.currentTime = seg.start;
      resultVideo.play();
    });
    segmentsList.appendChild(div);
  });
}

// ── Error ─────────────────────────────────────────────────────────────────────
function showError(msg) {
  showOnly(errorCard);
  errorMsg.textContent = msg;
}

retryBtn.addEventListener("click", () => { showOnly(inputCard); });

newJobBtn.addEventListener("click", () => {
  if (pollTimer) clearInterval(pollTimer);
  resultVideo.src = "";
  showOnly(inputCard);
});

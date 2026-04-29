# 🎬 AutoHighlight — AI-Powered Sports Highlight Generator

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.9%2B-blue?style=for-the-badge&logo=python" />
  <img src="https://img.shields.io/badge/FastAPI-0.100%2B-009688?style=for-the-badge&logo=fastapi" />
  <img src="https://img.shields.io/badge/Chrome_Extension-MV3-yellow?style=for-the-badge&logo=google-chrome" />
  <img src="https://img.shields.io/badge/PyTorch-LSTM-EE4C2C?style=for-the-badge&logo=pytorch" />
  <img src="https://img.shields.io/badge/FFmpeg-powered-green?style=for-the-badge&logo=ffmpeg" />
</p>

> Paste any YouTube sports match URL → get an AI-generated highlight reel in minutes, with automatic slow-motion on key moments.

---

## ✨ Features

- 🧠 **Multimodal LSTM** — Fuses visual (ResNet-18), audio (MFCCs), and text (BERT) features per 5-second window to classify highlights
- 🎥 **Automatic Slow-Motion** — Goal/key moments are automatically replayed at 0.5× speed with a "SLOW MO" badge overlay
- ⏱ **Duration Budget** — Constrains output to a user-defined max duration (default 8 min) by ranking segments by confidence score
- 🌐 **Chrome Extension UI** — One-click highlight generation directly from any YouTube tab
- 📡 **FastAPI Backend** — Async job queue with real-time progress polling (0→100%)
- 🔇 **Whisper Transcription** — Audio is transcribed with `faster-whisper` (base model) to extract text features
- 📦 **Portable** — Ships with local FFmpeg; no system-level installs needed

---

## 🗂 Project Structure

```
Automated_highlight/
├── backend/
│   ├── app.py                  # FastAPI server — job queue, endpoints, CORS
│   ├── highlight_pipeline.py   # Full ML pipeline (download → features → LSTM → assemble)
│   └── requirements.txt        # Backend dependencies
├── extension/
│   ├── manifest.json           # Chrome Extension Manifest V3 config
│   ├── popup.html              # Extension UI
│   ├── popup.css               # Dark glassmorphism design
│   ├── popup.js                # API calls, polling, in-extension video player
│   └── icons/                  # Extension icons (16, 48, 128 px)
├── models/
│   ├── multimodal_lstm.pt      # Trained LSTM checkpoint
│   └── threshold.json          # Classification threshold for inference
├── data/                       # Raw & processed feature cache (auto-generated)
├── output/                     # Generated highlight videos (auto-generated)
├── config.json                 # Pipeline hyperparameters & paths
├── requirements.txt            # Top-level/training dependencies
└── start_server.bat            # One-click backend launcher (Windows)
```

---

## ⚡ Quick Start

### Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Python | 3.9+ | Conda or venv recommended |
| Google Chrome | Latest | For the extension |
| CUDA (optional) | 11.x+ | GPU acceleration for LSTM inference |

---

### 1. Install Backend Dependencies

```bash
# From the repo root
pip install -r requirements.txt
pip install -r backend/requirements.txt
```

> The pipeline also depends on **FFmpeg**. A local copy is bundled in `ffmpeg_local/` and used automatically.

---

### 2. Start the Backend Server

**Windows — one-click:**
```
Double-click  start_server.bat
```

**Manual / any OS:**
```bash
python -m uvicorn backend.app:app --host 0.0.0.0 --port 8000 --reload
```

You should see:
```
INFO:     Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)
```

Verify the server is healthy:
```bash
curl http://localhost:8000/health
# → {"status":"ok"}
```

---

### 3. Load the Chrome Extension

1. Open Chrome → navigate to `chrome://extensions`
2. Toggle **Developer mode** (top-right)
3. Click **"Load unpacked"**
4. Select the `extension/` folder inside this repo
5. **AutoHighlight ⚡** appears in your Chrome toolbar

---

### 4. Generate a Highlight

1. Open any YouTube sports match page
2. Click the **AutoHighlight** extension icon — the URL is auto-filled
3. Adjust the **Max Duration** slider (default: 8 min)
4. Click **✨ Generate Highlights**
5. Monitor the real-time progress bar (typically **10–30 min** depending on video length & hardware)
6. When complete, a built-in video player appears — watch, seek between moments, or download the MP4

---

## 🔌 API Reference

The backend exposes a simple REST API:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Server liveness check |
| `POST` | `/api/generate` | Start a new highlight generation job |
| `GET` | `/api/status/{job_id}` | Poll job progress (returns 0–100% + message) |
| `GET` | `/videos/{filename}` | Stream or download the finished highlight MP4 |

### `POST /api/generate`

**Request body:**
```json
{
  "url": "https://www.youtube.com/watch?v=<match_id>",
  "max_minutes": 8
}
```

**Response:**
```json
{
  "job_id": "a3f2c1d0",
  "status": "queued",
  "progress": 0,
  "message": "Job queued…"
}
```

### `GET /api/status/{job_id}`

```json
{
  "job_id": "a3f2c1d0",
  "status": "done",
  "progress": 100,
  "message": "Highlight video ready!",
  "video_url": "/videos/a3f2c1d0_highlight.mp4",
  "segments": [[120, 135], [310, 325]],
  "budget_sec": 480.0
}
```

---

## 🧠 Pipeline Architecture

```
YouTube URL
    │
    ▼
┌───────────────────────────────────────────┐
│  Stage 1 — Download                       │
│  yt-dlp → best quality MP4               │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 2 — Audio Extraction               │
│  FFmpeg → WAV (22 050 Hz, mono)          │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 3 — Transcription                  │
│  faster-whisper (base) → timestamped text │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 4 — Scene / Kickoff Detection      │
│  Frame-diff analysis → skip intro         │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 5 — Multimodal Feature Extraction  │
│  Per 5 s window:                          │
│  • Visual  → ResNet-18 (512-d)           │
│  • Audio   → MFCCs (14-d)                │
│  • Text    → BERT (768-d)                │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 6 — LSTM Inference                 │
│  10-window chunks → highlight probability │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 7 — Budget Selection               │
│  Top-scoring segments within max_minutes  │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
┌───────────────────────────────────────────┐
│  Stage 8 — Video Assembly                 │
│  FFmpeg: goal clips → 0.5× slow-mo +     │
│  "SLOW MO" badge overlay → final MP4     │
└─────────────────┬─────────────────────────┘
                  │
                  ▼
              output/<job_id>_highlight.mp4
```

---

## ⚙️ Configuration (`config.json`)

| Key | Default | Description |
|-----|---------|-------------|
| `window_sec` | `5` | Duration of each analysis window (seconds) |
| `fps_sample` | `1` | Frames sampled per second for visual features |
| `n_mfcc` | `13` | Number of MFCC coefficients |
| `lstm_hidden` | `128` | LSTM hidden size |
| `lstm_layers` | `2` | Number of stacked LSTM layers |
| `dropout` | `0.4` | Dropout rate during training |
| `default_max_minutes` | `10` | Default highlight budget |
| `scene_change_thresh` | `30.0` | Frame-diff threshold for scene change detection |
| `model_path` | `models/multimodal_lstm.pt` | Path to trained LSTM checkpoint |
| `threshold_path` | `models/threshold.json` | Path to classification threshold file |

---

## 🏋️ Model Training

The LSTM was trained using a **Leave-One-Match-Out** cross-validation strategy to prevent match-level data leakage.

```bash
# Install training dependencies
pip install -r requirements.txt

# Run training notebook
jupyter notebook new.ipynb
```

Training features:
- **Mixup augmentation** (`alpha=0.2`) for regularisation
- **Time-shift augmentation** (±2 windows)
- **Gaussian noise** injection on audio features
- **Weighted BCE loss** (`pos_weight=3.0`) for class imbalance
- Early stopping with `patience=10`

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend API | FastAPI + Uvicorn |
| Video Download | yt-dlp |
| Video Processing | FFmpeg (local bundle) |
| Speech-to-Text | faster-whisper (base) |
| Visual Features | ResNet-18 (torchvision) |
| Text Features | BERT (HuggingFace Transformers) |
| Audio Features | librosa MFCCs |
| Highlight Model | PyTorch Bidirectional LSTM |
| Chrome Extension | Manifest V3 (vanilla JS) |

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Commit your changes: `git commit -m "feat: add my feature"`
4. Push to the branch: `git push origin feature/my-feature`
5. Open a Pull Request

---

## 📄 License

This project is for research and educational purposes.

# OneSong

A fast, **ad-free**, **no-login** music player that plays **full-length songs both online and offline** with **Live Synced Lyrics**.

## Features
- **Online Full-Song Streaming (Zero Ads, Zero Login)**: Powered by **Audius** and **Internet Archive (`archive.org`)** with no API keys or sign-in required.
- **Telugu, Tamil, Hindi & English**: Defaults to **Telugu** full-length songs (90s+ only) with one-click language tabs for **Telugu**, **Tamil**, **Hindi**, **English**, and **All Languages**.
- **Top 50 Ranked Search**: Searches Audius + Internet Archive + your Offline Library in parallel and ranks the **Top 50** full-length matches for the words you type.
- **New Trending Songs**: Browse **This Week / This Month / This Year / All Time** trending tracks with **`FULL`** and **`NEW`** badges and a **`↻ Refresh`** button.
- **Live Synced Lyrics (LRCLIB)**: Auto-loads time-synced or plain lyrics for the playing song, highlights and auto-scrolls the live line, lets you **click any line to seek**, caches lyrics offline, includes manual search, and lets you paste/edit custom lyrics.
- **True Offline Playback**:
  - **Save Offline** button on any song (saved as audio blobs in IndexedDB) + optional **Auto-save offline** toggle.
  - **Download MP3** button to save tracks directly to disk.
  - **Import Local Audio / Folders** (drag & drop MP3, WAV, OGG, M4A, FLAC, AAC, or WebM files).
  - **Service Worker PWA**: installs like an app and launches offline.
- **Local Playlists, Favorites, Queue, Shuffle, Repeat, Stop, Visualizer & Keyboard Shortcuts** (`Space`, `ArrowLeft/Right`, `ArrowUp/Down`, `N`, `P`, `M`, `L`, `/`).

## Quick Start (Windows)
Double-click `start-onesong.bat`, or run:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1 -Port 8090
```
Then open `http://localhost:8090`.

> **Note:** Open public APIs (Audius & Internet Archive) carry many full songs legally with no ads or login, though newer copyrighted film releases may not appear in open catalogs. You can import local MP3 files anytime for ad-free offline playback.

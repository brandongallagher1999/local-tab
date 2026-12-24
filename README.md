# LocalTab

**A local-first, Songsterr-style Guitar Pro tab player with YouTube MP3 sync.**

Built with **Electron**, **React**, **Bun**, **Vite**, and **[alphaTab](https://alphatab.net/)**.

---

## Screenshots

### Tab-Only Practice Mode (Light Paper + MP3 Sync)
![LocalTab Light Paper Tab View with MP3 Sync](docs/screenshots/player-light.png)

### Dark Studio Mode (Built-in Multi-Track Demo)
![LocalTab Dark Studio Theme](docs/screenshots/player-dark.png)

### Add Song Flow (YouTube Auto-Download + Songsterr Reference Lookup)
![LocalTab Add Song Modal](docs/screenshots/add-song-modal.png)

---

## Features

- **Clean Songsterr-Style Tablature**: Renders Guitar Pro (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gp7`, `.gp8`), MusicXML, and alphaTex files in **Tab Only** mode by default with a **Tab Only / + Notes** toggle (drums automatically switch to standard drum notation).
- **Crisp Vertical Playhead & Auto-Scroll**: High-contrast animated playhead cursor with beat highlighting and continuous scrolling in both **Light Paper** and **Dark Studio** themes.
- **YouTube URL Caching & Auto-Download**: Paste any YouTube URL into the top bar. If it's already cached locally in `~/LocalTab/library/<videoId>/`, it opens immediately; otherwise LocalTab automatically fetches metadata and downloads the `.mp3` via `yt-dlp` + `ffmpeg`.
- **Songsterr Search Reference**: Searches Songsterr's public API to match tabs and open the reference page in your browser. Attach any local `.gp` or MusicXML file by dialog or drag-and-drop — it's saved right alongside the `.mp3`.
- **Tight MP3 ↔ Tab Sync**:
  - Switch live between **Original MP3** backing track and **GP Synth**.
  - Fine-tune beat 1 alignment with **Offset (`-100` / `-20` / `+20` / `+100 ms`)** and a one-click **Snap** button (persisted per song).
  - Exact timestamp preservation across **Pause/Resume**, **instrument switching**, **seeking/scrubbing**, and **speed changes**.
- **Built-in Practice Tools**:
  - **1-bar Count-In** (uses a crisp Web Audio click track in MP3 mode and respects time signature, tempo, and speed).
  - **Metronome Click** (in Synth mode), **Looping** (drag across bars on the tab to loop a section), and **Speed control** (`25%`–`150%`).
  - Per-track **Mute**, **Solo**, and **Volume** controls in the left mixer sidebar.
- **Persistent Local Library**: Automatically reopens your most recently played song (along with its `.gp`, `.mp3`, and sync offset) every time you launch the app.
- **Works Out of the Box**: Includes an original 3-track demo (*Garage Riff in E Minor*: Guitar, Bass, Drums) so playback works immediately before importing any files.

---

## Prerequisites

For automatic YouTube `.mp3` downloads, install `yt-dlp` and `ffmpeg`:

```bash
brew install yt-dlp ffmpeg
```

> LocalTab auto-detects both tools (including `/opt/homebrew/bin` and `/usr/local/bin`) and shows a **Re-check** button inside the Add Song modal. You can also import and play local `.gp` and `.mp3` files without them.

---

## Getting Started

Requires **[Bun](https://bun.sh/)** (`1.x+`).

```bash
# Install dependencies (includes Electron binary via trustedDependencies)
bun install

# Start Vite dev server + Electron window
bun run dev
```

To build and launch the production desktop app:

```bash
bun run start
```

Other useful scripts:

```bash
bun run typecheck       # Type-check renderer & Electron main process
bun run build           # Build dist/ (Vite) and dist-electron/ (tsc)
bun run build:renderer  # Build renderer only
bun run build:electron  # Build Electron main/preload only
```

---

## Local Library Layout

All cached songs are stored locally in your home directory (never uploaded anywhere):

```text
~/LocalTab/library/
└── <youtubeVideoId-or-localId>/
    ├── meta.json    # Title, artist, YouTube/Songsterr links, audioOffsetMs, timestamps
    ├── audio.mp3    # Downloaded YouTube audio or imported local audio
    └── tab.gp       # Attached Guitar Pro / MusicXML / alphaTex file
```

Click the folder icon in the **Now Playing** card or **Library** drawer to reveal any song folder in Finder.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Esc` | Stop |
| `C` | Toggle 1-bar Count-In |
| `M` | Toggle Metronome Click |
| `L` | Toggle Loop |
| `←` / `→` | Seek ±5 seconds (`Shift` for ±10 seconds) |
| `-` / `+` | Adjust playback speed ±5% |

---

## Sync Tips

- If a YouTube MP3 has a brief silence or intro before the first note, play until beat 1 of bar 1, pause, and click **Snap** (or nudge **Offset** by `±20 ms` / `±100 ms`).
- For best alignment, prefer official/studio audio uploads over music videos with extended intros or skits.

---

## Tech Stack

- **Desktop Shell**: Electron 35 (`contextIsolation`, `sandbox`, custom `localtab://` protocol for secure Web Worker/AudioWorklet loading and range-request audio streaming)
- **Tab Rendering & Synth**: `@coderline/alphatab` + `@coderline/alphatab-vite` (Bravura SMuFL font + Sonivox SoundFont)
- **UI**: React 19, TypeScript, Vite 6, `lucide-react`
- **Runtime / Package Manager**: Bun

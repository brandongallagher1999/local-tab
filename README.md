# LocalTab

A local-first, Songsterr-style Guitar Pro tab player built with **Electron**, **React**, **Vite**, and **alphaTab**.

## Features

- **Local Songsterr-style player**: Smooth tablature + standard notation rendering with auto-scroll cursor, track switcher, per-track Mute/Solo/Volume, light paper & dark studio sheet themes.
- **Practice controls**: Play/Pause, Stop, Restart, **1-bar Count-In**, **Metronome Click**, **Looping** (drag across bars on the tab to loop a section), and **Speed control** (25%–150%).
- **YouTube URL caching & MP3 download**: Paste a YouTube URL (e.g. `https://www.youtube.com/watch?v=hTWKbfoikeg`). LocalTab checks `~/LocalTab/library/<videoId>/` first and opens cached songs immediately. If not cached, it downloads the audio as `.mp3` via `yt-dlp` + `ffmpeg`.
- **Songsterr lookup & `.gp` tab attachment**: Queries Songsterr's public search API to match tabs and open the reference page in your browser, then drag-and-drop or attach `.gp` / `.gp3` / `.gp4` / `.gp5` / `.gpx` / `.gp7` / `.gp8` / MusicXML files straight into the song folder.
- **MP3 ↔ Tab Sync**: Switch between **Original MP3** backing track and **GP Synth** anytime, with live millisecond **Offset** nudging and **Snap** alignment persisted per song.
- **Built-in Demo**: Ships with an original multi-track (Guitar, Bass, Drums) riff so playback, count-in, looping, and track mixing work immediately.

## Prerequisites (for YouTube MP3 downloads)

```bash
brew install yt-dlp ffmpeg
```

*(You can still open and play local `.gp` and `.mp3` files without installing `yt-dlp`/`ffmpeg`.)*

## Development & Running

```bash
bun install
bun run dev      # Starts Vite dev server + Electron window
```

To build and run the standalone production bundle:

```bash
bun run start    # Runs vite build + tsc (electron) + electron .
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Esc` | Stop |
| `C` | Toggle 1-bar Count-In |
| `M` | Toggle Metronome Click |
| `L` | Toggle Loop |
| `←` / `→` | Seek ±5s (`Shift` for ±10s) |
| `-` / `+` | Adjust speed ±5% |

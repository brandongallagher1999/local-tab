import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { ensureLibraryDir, getSongDir, parseArtistAndTitle, upsertSongMeta } from './library';
import type { DownloadProgressEvent, SongMeta, ToolStatus } from './types';

const execFileAsync = promisify(execFile);

const EXTRA_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];

function buildAugmentedPath(): string {
  const current = process.env.PATH ?? '';
  const parts = new Set(current.split(path.delimiter).filter(Boolean));
  for (const dir of EXTRA_BIN_DIRS) {
    parts.add(dir);
  }
  return Array.from(parts).join(path.delimiter);
}

function findBinary(name: string): string | undefined {
  const candidates: string[] = [];
  for (const dir of EXTRA_BIN_DIRS) {
    candidates.push(path.join(dir, name));
  }
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, name));
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return undefined;
}

async function getVersion(binaryPath: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout, stderr } = await execFileAsync(binaryPath, args, {
      timeout: 4000,
      env: { ...process.env, PATH: buildAugmentedPath() },
    });
    const text = (stdout || stderr).trim().split('\n')[0];
    return text?.slice(0, 80);
  } catch {
    return undefined;
  }
}

export async function getToolStatus(): Promise<ToolStatus> {
  const ytDlpPath = findBinary('yt-dlp');
  const ffmpegPath = findBinary('ffmpeg');

  const [ytDlpVersion, ffmpegVersion] = await Promise.all([
    ytDlpPath ? getVersion(ytDlpPath, ['--version']) : Promise.resolve(undefined),
    ffmpegPath ? getVersion(ffmpegPath, ['-version']) : Promise.resolve(undefined),
  ]);

  return {
    ytDlp: {
      installed: Boolean(ytDlpPath),
      path: ytDlpPath,
      version: ytDlpVersion,
    },
    ffmpeg: {
      installed: Boolean(ffmpegPath),
      path: ffmpegPath,
      version: ffmpegVersion,
    },
    libraryDir: ensureLibraryDir(),
  };
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        const id = parts[1];
        if (/^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchYouTubeOEmbed(videoId: string): Promise<{
  title: string;
  artist: string;
  thumbnailUrl: string;
}> {
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  try {
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error(`oEmbed returned ${res.status}`);
    }
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const parsed = parseArtistAndTitle(data.title || `YouTube ${videoId}`, data.author_name || 'Unknown Artist');
    return {
      title: parsed.title,
      artist: parsed.artist,
      thumbnailUrl: data.thumbnail_url || fallbackThumb,
    };
  } catch {
    return {
      title: `YouTube Video (${videoId})`,
      artist: 'Unknown Artist',
      thumbnailUrl: fallbackThumb,
    };
  }
}

export async function downloadYouTubeAudio(
  params: {
    youtubeUrl: string;
    title?: string;
    artist?: string;
    songsterrUrl?: string;
    songsterrId?: number;
  },
  onProgress: (event: DownloadProgressEvent) => void
): Promise<SongMeta> {
  const videoId = extractYouTubeVideoId(params.youtubeUrl);
  if (!videoId) {
    throw new Error('Invalid YouTube URL or video ID.');
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const songDir = getSongDir(videoId);
  fs.mkdirSync(songDir, { recursive: true });

  onProgress({
    songId: videoId,
    stage: 'metadata',
    percent: 5,
    message: 'Fetching video metadata...',
  });

  const oembed = await fetchYouTubeOEmbed(videoId);
  const title = params.title?.trim() || oembed.title;
  const artist = params.artist?.trim() || oembed.artist;

  const ytDlpPath = findBinary('yt-dlp');
  const ffmpegPath = findBinary('ffmpeg');

  if (!ytDlpPath) {
    onProgress({
      songId: videoId,
      stage: 'error',
      percent: 0,
      message: 'yt-dlp is not installed. Run "brew install yt-dlp ffmpeg" or import a local MP3.',
    });
    throw new Error('yt-dlp is not installed. Install with: brew install yt-dlp ffmpeg');
  }

  const outputTemplate = path.join(songDir, 'audio.%(ext)s');
  const finalMp3Path = path.join(songDir, 'audio.mp3');

  const args: string[] = [
    '--no-playlist',
    '--newline',
    '--progress',
    '-f',
    'bestaudio/best',
    '-o',
    outputTemplate,
  ];

  if (ffmpegPath) {
    args.push('--ffmpeg-location', path.dirname(ffmpegPath), '-x', '--audio-format', 'mp3', '--audio-quality', '0');
  }

  args.push(canonicalUrl);

  onProgress({
    songId: videoId,
    stage: 'downloading',
    percent: 10,
    message: ffmpegPath ? 'Downloading audio stream...' : 'Downloading audio (install ffmpeg for MP3 conversion)...',
  });

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ytDlpPath, args, {
      env: { ...process.env, PATH: buildAugmentedPath() },
    });

    let stderrBuf = '';

    const handleLine = (line: string) => {
      const pctMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (pctMatch) {
        const pct = Math.min(90, Math.max(10, Math.round(Number(pctMatch[1]) * 0.8 + 10)));
        onProgress({
          songId: videoId,
          stage: 'downloading',
          percent: pct,
          message: `Downloading audio (${pctMatch[1]}%)...`,
        });
      } else if (line.includes('[ExtractAudio]')) {
        onProgress({
          songId: videoId,
          stage: 'converting',
          percent: 94,
          message: 'Converting to MP3 with ffmpeg...',
        });
      }
    };

    let stdoutRemainder = '';
    child.stdout.on('data', (chunk: Buffer) => {
      const text = stdoutRemainder + chunk.toString('utf-8');
      const lines = text.split(/\r?\n/);
      stdoutRemainder = lines.pop() ?? '';
      lines.forEach(handleLine);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      reject(err);
    });

    child.on('close', (code) => {
      if (stdoutRemainder) handleLine(stdoutRemainder);
      if (code !== 0) {
        reject(new Error(`yt-dlp exited with code ${code}: ${stderrBuf.trim().slice(-400)}`));
        return;
      }
      resolve();
    });
  });

  // Determine the downloaded audio filename
  let audioFileName = fs.existsSync(finalMp3Path) ? 'audio.mp3' : undefined;
  if (!audioFileName) {
    const files = fs.readdirSync(songDir);
    audioFileName = files.find((f) => f.startsWith('audio.') && !f.endsWith('.part') && !f.endsWith('.ytdl'));
  }

  if (!audioFileName) {
    throw new Error('Download completed but no audio file was found in the library folder.');
  }

  const saved = upsertSongMeta(videoId, {
    title,
    artist,
    youtubeUrl: canonicalUrl,
    youtubeId: videoId,
    thumbnailUrl: oembed.thumbnailUrl,
    songsterrUrl: params.songsterrUrl,
    songsterrId: params.songsterrId,
    audioFile: audioFileName,
    audioOffsetMs: 0,
  });

  onProgress({
    songId: videoId,
    stage: 'done',
    percent: 100,
    message: `Saved ${audioFileName} to local library.`,
  });

  return saved;
}

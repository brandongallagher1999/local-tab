import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { AppConfig, SongMeta } from './types';

export const ALLOWED_TAB_EXTENSIONS = new Set([
  '.gp',
  '.gp3',
  '.gp4',
  '.gp5',
  '.gpx',
  '.gp7',
  '.gp8',
  '.xml',
  '.musicxml',
  '.mxl',
  '.capx',
  '.atex',
  '.alphatex',
]);

export const ALLOWED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.flac',
  '.aac',
  '.opus',
  '.webm',
]);

export function getAppRootDir(): string {
  return path.join(os.homedir(), 'LocalTab');
}

export function getConfigPath(): string {
  return path.join(getAppRootDir(), 'config.json');
}

export function loadConfig(): AppConfig {
  const defaultDir = path.join(getAppRootDir(), 'library');
  try {
    const configPath = getConfigPath();
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Partial<AppConfig>;
      if (parsed.libraryDir && typeof parsed.libraryDir === 'string') {
        return { libraryDir: parsed.libraryDir };
      }
    }
  } catch {
    // Fall back to default config.
  }
  return { libraryDir: defaultDir };
}

export function ensureLibraryDir(): string {
  const { libraryDir } = loadConfig();
  fs.mkdirSync(libraryDir, { recursive: true });
  return libraryDir;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleaned) {
    throw new Error('Invalid song identifier');
  }
  return cleaned;
}

export function getSongDir(songId: string): string {
  const libraryDir = ensureLibraryDir();
  const safeId = sanitizeId(songId);
  const fullPath = path.resolve(libraryDir, safeId);
  const resolvedRoot = path.resolve(libraryDir);
  if (!fullPath.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Resolved song path escaped library directory');
  }
  return fullPath;
}

export function getSongFilePath(songId: string, filename: string): string {
  const songDir = getSongDir(songId);
  const baseName = path.basename(filename);
  const fullPath = path.resolve(songDir, baseName);
  if (!fullPath.startsWith(songDir + path.sep)) {
    throw new Error('Resolved file path escaped song directory');
  }
  return fullPath;
}

export function getSongMetaPath(songId: string): string {
  return path.join(getSongDir(songId), 'meta.json');
}

export function listSongs(): SongMeta[] {
  const libraryDir = ensureLibraryDir();
  const entries = fs.readdirSync(libraryDir, { withFileTypes: true });
  const songs: SongMeta[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const metaPath = path.join(libraryDir, entry.name, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as SongMeta;
      // Verify attached files still exist on disk
      if (meta.tabFile && !fs.existsSync(path.join(libraryDir, entry.name, path.basename(meta.tabFile)))) {
        meta.tabFile = undefined;
      }
      if (meta.audioFile && !fs.existsSync(path.join(libraryDir, entry.name, path.basename(meta.audioFile)))) {
        meta.audioFile = undefined;
      }
      songs.push(meta);
    } catch {
      // Skip corrupted metadata files
    }
  }

  return songs.sort((a, b) => {
    const aTime = Date.parse(a.lastPlayedAt || a.updatedAt || a.createdAt) || 0;
    const bTime = Date.parse(b.lastPlayedAt || b.updatedAt || b.createdAt) || 0;
    return bTime - aTime;
  });
}

export function getSong(songId: string): SongMeta | null {
  try {
    const metaPath = getSongMetaPath(songId);
    if (!fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as SongMeta;
    const songDir = getSongDir(songId);
    if (meta.tabFile && !fs.existsSync(path.join(songDir, path.basename(meta.tabFile)))) {
      meta.tabFile = undefined;
    }
    if (meta.audioFile && !fs.existsSync(path.join(songDir, path.basename(meta.audioFile)))) {
      meta.audioFile = undefined;
    }
    return meta;
  } catch {
    return null;
  }
}

export function findSongByYouTubeId(videoId: string): SongMeta | null {
  const direct = getSong(videoId);
  if (direct) return direct;
  return listSongs().find((s) => s.youtubeId === videoId) ?? null;
}

export function saveSongMeta(meta: SongMeta): SongMeta {
  const songDir = getSongDir(meta.id);
  fs.mkdirSync(songDir, { recursive: true });
  const updated: SongMeta = {
    ...meta,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(getSongMetaPath(meta.id), JSON.stringify(updated, null, 2), 'utf-8');
  return updated;
}

export function upsertSongMeta(
  songId: string,
  defaults: Omit<SongMeta, 'id' | 'createdAt' | 'updatedAt'> & { createdAt?: string }
): SongMeta {
  const existing = getSong(songId);
  const now = new Date().toISOString();
  if (existing) {
    return saveSongMeta({
      ...existing,
      ...defaults,
      id: existing.id,
      tabFile: defaults.tabFile ?? existing.tabFile,
      audioFile: defaults.audioFile ?? existing.audioFile,
      songsterrUrl: defaults.songsterrUrl ?? existing.songsterrUrl,
      songsterrId: defaults.songsterrId ?? existing.songsterrId,
      audioOffsetMs: existing.audioOffsetMs ?? defaults.audioOffsetMs ?? 0,
      lastPlayedAt: existing.lastPlayedAt,
      createdAt: existing.createdAt,
      updatedAt: now,
    });
  }
  return saveSongMeta({
    ...defaults,
    id: sanitizeId(songId),
    audioOffsetMs: defaults.audioOffsetMs ?? 0,
    createdAt: defaults.createdAt ?? now,
    updatedAt: now,
  });
}

export function updateSongMeta(
  songId: string,
  patch: Partial<
    Pick<
      SongMeta,
      | 'title'
      | 'artist'
      | 'audioOffsetMs'
      | 'syncPoints'
      | 'songsterrUrl'
      | 'songsterrId'
      | 'lastPlayedAt'
      | 'bpmOverride'
      | 'tabFile'
      | 'audioFile'
    >
  >
): SongMeta {
  const existing = getSong(songId);
  if (!existing) {
    throw new Error(`Song not found: ${songId}`);
  }
  return saveSongMeta({
    ...existing,
    ...patch,
    id: existing.id,
  });
}

export function copyTabIntoSong(songId: string, sourceFilePath: string): SongMeta {
  const ext = path.extname(sourceFilePath).toLowerCase();
  if (!ALLOWED_TAB_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported tab file format: ${ext || '(none)'}`);
  }
  const songDir = getSongDir(songId);
  fs.mkdirSync(songDir, { recursive: true });
  const targetName = `tab${ext}`;
  const targetPath = path.join(songDir, targetName);
  fs.copyFileSync(sourceFilePath, targetPath);

  const existing = getSong(songId);
  const parsedName = parseArtistAndTitle(path.basename(sourceFilePath, ext));
  if (existing) {
    return saveSongMeta({
      ...existing,
      tabFile: targetName,
    });
  }
  return upsertSongMeta(songId, {
    title: parsedName.title,
    artist: parsedName.artist,
    tabFile: targetName,
    audioOffsetMs: 0,
  });
}

export function copyAudioIntoSong(songId: string, sourceFilePath: string): SongMeta {
  const ext = path.extname(sourceFilePath).toLowerCase();
  if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported audio file format: ${ext || '(none)'}`);
  }
  const existing = getSong(songId);
  if (!existing) {
    throw new Error(`Song not found: ${songId}`);
  }
  const songDir = getSongDir(songId);
  fs.mkdirSync(songDir, { recursive: true });
  const targetName = `audio${ext}`;
  const targetPath = path.join(songDir, targetName);
  fs.copyFileSync(sourceFilePath, targetPath);
  return saveSongMeta({
    ...existing,
    audioFile: targetName,
  });
}

export function createSongFromTabPath(sourceFilePath: string): SongMeta {
  const ext = path.extname(sourceFilePath).toLowerCase();
  if (!ALLOWED_TAB_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported tab file format: ${ext || '(none)'}`);
  }
  const baseName = path.basename(sourceFilePath, ext);
  const slug = baseName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const hash = crypto.createHash('sha1').update(sourceFilePath).digest('hex').slice(0, 8);
  const songId = `local-${slug || 'tab'}-${hash}`;
  return copyTabIntoSong(songId, sourceFilePath);
}

export function writeTabBytes(songId: string | null, fileName: string, bytes: Uint8Array): SongMeta {
  const ext = path.extname(fileName).toLowerCase();
  if (!ALLOWED_TAB_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported tab file format: ${ext || '(none)'}`);
  }
  const baseName = path.basename(fileName, ext);
  const targetId =
    songId ??
    `local-${
      baseName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'tab'
    }-${crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 8)}`;

  const songDir = getSongDir(targetId);
  fs.mkdirSync(songDir, { recursive: true });
  const targetName = `tab${ext}`;
  fs.writeFileSync(path.join(songDir, targetName), bytes);

  const existing = getSong(targetId);
  if (existing) {
    return saveSongMeta({
      ...existing,
      tabFile: targetName,
    });
  }
  const parsed = parseArtistAndTitle(baseName);
  return upsertSongMeta(targetId, {
    title: parsed.title,
    artist: parsed.artist,
    tabFile: targetName,
    audioOffsetMs: 0,
  });
}

export function writeAudioBytes(songId: string, fileName: string, bytes: Uint8Array): SongMeta {
  const ext = path.extname(fileName).toLowerCase();
  if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported audio file format: ${ext || '(none)'}`);
  }
  const existing = getSong(songId);
  if (!existing) {
    throw new Error(`Song not found: ${songId}`);
  }
  const songDir = getSongDir(songId);
  fs.mkdirSync(songDir, { recursive: true });
  const targetName = `audio${ext}`;
  fs.writeFileSync(path.join(songDir, targetName), bytes);
  return saveSongMeta({
    ...existing,
    audioFile: targetName,
  });
}

export function deleteSong(songId: string): boolean {
  const songDir = getSongDir(songId);
  if (!fs.existsSync(songDir)) return false;
  fs.rmSync(songDir, { recursive: true, force: true });
  return true;
}

export function parseArtistAndTitle(rawTitle: string, fallbackArtist = 'Unknown Artist'): {
  artist: string;
  title: string;
} {
  // Strip common YouTube noise like (Official Music Video), [HD], etc.
  const cleaned = rawTitle
    .replace(/\s*\((official|music|lyric|lyrics|audio|video|hd|4k|remastered|live)[^)]*\)/gi, '')
    .replace(/\s*\[(official|music|lyric|lyrics|audio|video|hd|4k|remastered|live)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const dashMatch = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    return {
      artist: dashMatch[1].trim(),
      title: dashMatch[2].trim(),
    };
  }
  return {
    artist: fallbackArtist.replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist',
    title: cleaned || rawTitle,
  };
}

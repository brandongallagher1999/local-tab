export interface SyncPointData {
  barIndex: number;
  millisecondOffset: number;
}

export interface SongMeta {
  id: string;
  title: string;
  artist: string;
  youtubeUrl?: string;
  youtubeId?: string;
  thumbnailUrl?: string;
  songsterrUrl?: string;
  songsterrId?: number;
  tabFile?: string; // filename inside song folder, e.g. "tab.gp"
  audioFile?: string; // filename inside song folder, e.g. "audio.mp3"
  audioOffsetMs: number; // positive = audio starts before tab beat 1 (or delay tab cursor relative to audio)
  syncPoints?: SyncPointData[];
  bpmOverride?: number;
  createdAt: string;
  updatedAt: string;
  lastPlayedAt?: string;
}

export interface ToolStatus {
  ytDlp: { installed: boolean; path?: string; version?: string };
  ffmpeg: { installed: boolean; path?: string; version?: string };
  libraryDir: string;
}

export interface DownloadProgressEvent {
  songId: string;
  stage: 'metadata' | 'downloading' | 'converting' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface YouTubeLookupResult {
  videoId: string;
  url: string;
  title: string;
  artist: string;
  thumbnailUrl: string;
  cachedSong: SongMeta | null;
}

export interface SongsterrSearchResult {
  id: number;
  title: string;
  artist: string;
  url: string;
  hasChords?: boolean;
  tracks?: string[];
}

export interface AppConfig {
  libraryDir: string;
}

export interface LocalTabApi {
  getToolStatus: () => Promise<ToolStatus>;
  listSongs: () => Promise<SongMeta[]>;
  getSong: (songId: string) => Promise<SongMeta | null>;
  lookupYouTube: (urlOrId: string) => Promise<YouTubeLookupResult>;
  downloadYouTubeAudio: (input: {
    youtubeUrl: string;
    title?: string;
    artist?: string;
    songsterrUrl?: string;
    songsterrId?: number;
  }) => Promise<SongMeta>;
  searchSongsterr: (query: string) => Promise<SongsterrSearchResult[]>;
  importTabFile: (songId?: string) => Promise<SongMeta | null>;
  importAudioFile: (songId: string) => Promise<SongMeta | null>;
  attachTabFromPath: (songId: string, filePath: string) => Promise<SongMeta>;
  attachAudioFromPath: (songId: string, filePath: string) => Promise<SongMeta>;
  createSongFromTabPath: (filePath: string) => Promise<SongMeta>;
  saveTabBytes: (songId: string | null, fileName: string, bytes: Uint8Array) => Promise<SongMeta>;
  saveAudioBytes: (songId: string, fileName: string, bytes: Uint8Array) => Promise<SongMeta>;
  readSongTabBytes: (songId: string) => Promise<Uint8Array | null>;
  getSongAudioUrl: (songId: string) => Promise<string | null>;
  readSongAudioBytes: (songId: string) => Promise<Uint8Array | null>;
  autoSyncSong: (songId: string, barStartsMs: number[]) => Promise<SongMeta>;
  updateSongMeta: (
    songId: string,
    patch: Partial<Pick<SongMeta, 'title' | 'artist' | 'audioOffsetMs' | 'syncPoints' | 'songsterrUrl' | 'songsterrId' | 'lastPlayedAt' | 'bpmOverride'>>
  ) => Promise<SongMeta>;
  deleteSong: (songId: string) => Promise<boolean>;
  revealLibraryFolder: (songId?: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  onDownloadProgress: (callback: (event: DownloadProgressEvent) => void) => () => void;
}

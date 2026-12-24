import type {
  DownloadProgressEvent,
  LocalTabApi,
  SongMeta,
  SongsterrSearchResult,
  SyncPointData,
  ToolStatus,
  YouTubeLookupResult,
} from '../electron/types';

export type {
  DownloadProgressEvent,
  LocalTabApi,
  SongMeta,
  SongsterrSearchResult,
  SyncPointData,
  ToolStatus,
  YouTubeLookupResult,
};

export interface TrackInfo {
  index: number;
  name: string;
  shortName: string;
  program: number;
  isPercussion: boolean;
  isMuted: boolean;
  isSolo: boolean;
  volume: number; // 0..1
  color: string;
}

export type AudioMode = 'synth' | 'backingTrack';
export type SheetTheme = 'light' | 'dark';

declare global {
  interface Window {
    localTab: LocalTabApi;
  }
}

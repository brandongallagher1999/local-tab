import { contextBridge, ipcRenderer } from 'electron';
import type { DownloadProgressEvent, LocalTabApi } from './types';

const api: LocalTabApi = {
  getToolStatus: () => ipcRenderer.invoke('tools:status'),
  listSongs: () => ipcRenderer.invoke('library:list'),
  getSong: (songId) => ipcRenderer.invoke('library:get', songId),
  lookupYouTube: (urlOrId) => ipcRenderer.invoke('youtube:lookup', urlOrId),
  downloadYouTubeAudio: (input) => ipcRenderer.invoke('youtube:downloadAudio', input),
  searchSongsterr: (query) => ipcRenderer.invoke('songsterr:search', query),
  importTabFile: (songId) => ipcRenderer.invoke('library:importTabDialog', songId),
  importAudioFile: (songId) => ipcRenderer.invoke('library:importAudioDialog', songId),
  attachTabFromPath: (songId, filePath) => ipcRenderer.invoke('library:attachTabPath', songId, filePath),
  attachAudioFromPath: (songId, filePath) => ipcRenderer.invoke('library:attachAudioPath', songId, filePath),
  createSongFromTabPath: (filePath) => ipcRenderer.invoke('library:createFromTabPath', filePath),
  saveTabBytes: (songId, fileName, bytes) => ipcRenderer.invoke('library:saveTabBytes', songId, fileName, bytes),
  saveAudioBytes: (songId, fileName, bytes) => ipcRenderer.invoke('library:saveAudioBytes', songId, fileName, bytes),
  readSongTabBytes: (songId) => ipcRenderer.invoke('library:readTabBytes', songId),
  getSongAudioUrl: (songId) => ipcRenderer.invoke('library:getAudioUrl', songId),
  readSongAudioBytes: (songId) => ipcRenderer.invoke('library:readAudioBytes', songId),
  autoSyncSong: (songId, barStartsMs) => ipcRenderer.invoke('library:autoSync', songId, barStartsMs),
  updateSongMeta: (songId, patch) => ipcRenderer.invoke('library:updateMeta', songId, patch),
  deleteSong: (songId) => ipcRenderer.invoke('library:delete', songId),
  revealLibraryFolder: (songId) => ipcRenderer.invoke('library:reveal', songId),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  onDownloadProgress: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: DownloadProgressEvent) => {
      callback(data);
    };
    ipcRenderer.on('youtube:downloadProgress', listener);
    return () => {
      ipcRenderer.removeListener('youtube:downloadProgress', listener);
    };
  },
};

contextBridge.exposeInMainWorld('localTab', api);

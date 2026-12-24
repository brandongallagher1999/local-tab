import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from 'electron';
import {
  copyAudioIntoSong,
  copyTabIntoSong,
  createSongFromTabPath,
  deleteSong,
  ensureLibraryDir,
  findSongByYouTubeId,
  getSong,
  getSongDir,
  getSongFilePath,
  listSongs,
  updateSongMeta,
  writeAudioBytes,
  writeTabBytes,
} from './library';
import { searchSongsterr } from './songsterr';
import { autoSyncSong } from './sync';
import { downloadYouTubeAudio, extractYouTubeVideoId, fetchYouTubeOEmbed, getToolStatus } from './tools';
import type { DownloadProgressEvent, SongMeta } from './types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'localtab',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;

function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, '../build/icon.png'),
    path.join(process.resourcesPath ?? '', 'build/icon.png'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const icon = nativeImage.createFromPath(candidate);
      if (!icon.isEmpty()) return icon;
    }
  }
  return undefined;
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
      return 'audio/mp4';
    case '.ogg':
      return 'audio/ogg';
    case '.flac':
      return 'audio/flac';
    case '.aac':
      return 'audio/aac';
    case '.opus':
      return 'audio/opus';
    case '.webm':
      return 'audio/webm';
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs':
      return 'text/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.woff':
      return 'font/woff';
    case '.woff2':
      return 'font/woff2';
    case '.otf':
      return 'font/otf';
    case '.eot':
      return 'application/vnd.ms-fontobject';
    case '.sf2':
    case '.sf3':
      return 'application/octet-stream';
    case '.png':
      return 'image/png';
    default:
      return 'application/octet-stream';
  }
}

function registerLocalTabProtocol() {
  const distDir = path.resolve(__dirname, '../dist');

  protocol.handle('localtab', (request) => {
    try {
      const url = new URL(request.url);

      // Serve built renderer assets from localtab://app/ so Web Workers & AudioWorklets work with a real secure origin.
      if (url.hostname === 'app') {
        const requested = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
        const safePath = path.resolve(distDir, '.' + requested);
        if (!safePath.startsWith(distDir + path.sep) && safePath !== distDir) {
          return new Response('Forbidden', { status: 403 });
        }
        if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
          return new Response('Not found', { status: 404 });
        }
        const data = fs.readFileSync(safePath);
        return new Response(new Uint8Array(data), {
          status: 200,
          headers: {
            'Content-Type': getMimeType(safePath),
            'Content-Length': String(data.byteLength),
          },
        });
      }

      if (url.hostname !== 'media') {
        return new Response('Not found', { status: 404 });
      }
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length !== 2) {
        return new Response('Invalid media path', { status: 400 });
      }
      const songId = decodeURIComponent(parts[0]);
      const fileName = decodeURIComponent(parts[1]);
      const filePath = getSongFilePath(songId, fileName);
      if (!fs.existsSync(filePath)) {
        return new Response('File not found', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const total = stat.size;
      const rangeHeader = request.headers.get('range');
      const mimeType = getMimeType(filePath);

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        if (match) {
          const start = match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
          if (start >= 0 && start <= end && end < total) {
            const chunk = fs.readFileSync(filePath).subarray(start, end + 1);
            return new Response(new Uint8Array(chunk), {
              status: 206,
              headers: {
                'Content-Type': mimeType,
                'Content-Length': String(chunk.byteLength),
                'Content-Range': `bytes ${start}-${end}/${total}`,
                'Accept-Ranges': 'bytes',
              },
            });
          }
        }
      }

      const data = fs.readFileSync(filePath);
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(total),
          'Accept-Ranges': 'bytes',
        },
      });
    } catch {
      return new Response('Forbidden', { status: 403 });
    }
  });
}

function createWindow() {
  const appIcon = resolveAppIcon();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0e1116',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    icon: appIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL('localtab://app/index.html');
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('tools:status', () => getToolStatus());

  ipcMain.handle('library:list', () => listSongs());

  ipcMain.handle('library:get', (_e, songId: string) => getSong(songId));

  ipcMain.handle('youtube:lookup', async (_e, urlOrId: string) => {
    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) {
      throw new Error('Please paste a valid YouTube URL (e.g. https://www.youtube.com/watch?v=hTWKbfoikeg) or 11-character video ID.');
    }
    const cachedSong = findSongByYouTubeId(videoId);
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    if (cachedSong) {
      return {
        videoId,
        url: canonicalUrl,
        title: cachedSong.title,
        artist: cachedSong.artist,
        thumbnailUrl: cachedSong.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        cachedSong,
      };
    }
    const meta = await fetchYouTubeOEmbed(videoId);
    return {
      videoId,
      url: canonicalUrl,
      title: meta.title,
      artist: meta.artist,
      thumbnailUrl: meta.thumbnailUrl,
      cachedSong: null,
    };
  });

  ipcMain.handle(
    'youtube:downloadAudio',
    async (
      _e,
      input: {
        youtubeUrl: string;
        title?: string;
        artist?: string;
        songsterrUrl?: string;
        songsterrId?: number;
      }
    ) => {
      const sendProgress = (event: DownloadProgressEvent) => {
        mainWindow?.webContents.send('youtube:downloadProgress', event);
      };
      return downloadYouTubeAudio(input, sendProgress);
    }
  );

  ipcMain.handle('songsterr:search', (_e, query: string) => searchSongsterr(query));

  ipcMain.handle('library:importTabDialog', async (_e, songId?: string): Promise<SongMeta | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Select Guitar Pro or MusicXML Tab File',
      properties: ['openFile'],
      filters: [
        {
          name: 'Tab & Notation Files',
          extensions: ['gp', 'gp3', 'gp4', 'gp5', 'gpx', 'gp7', 'gp8', 'xml', 'musicxml', 'mxl', 'atex', 'alphatex'],
        },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const selectedPath = result.filePaths[0];
    return songId ? copyTabIntoSong(songId, selectedPath) : createSongFromTabPath(selectedPath);
  });

  ipcMain.handle('library:importAudioDialog', async (_e, songId: string): Promise<SongMeta | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Select Audio File (.mp3, .wav, .m4a, .ogg)',
      properties: ['openFile'],
      filters: [
        { name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac', 'opus', 'webm'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return copyAudioIntoSong(songId, result.filePaths[0]);
  });

  ipcMain.handle('library:attachTabPath', (_e, songId: string, filePath: string) =>
    copyTabIntoSong(songId, filePath)
  );

  ipcMain.handle('library:attachAudioPath', (_e, songId: string, filePath: string) =>
    copyAudioIntoSong(songId, filePath)
  );

  ipcMain.handle('library:createFromTabPath', (_e, filePath: string) => createSongFromTabPath(filePath));

  ipcMain.handle(
    'library:saveTabBytes',
    (_e, songId: string | null, fileName: string, bytes: Uint8Array) =>
      writeTabBytes(songId, fileName, bytes)
  );

  ipcMain.handle(
    'library:saveAudioBytes',
    (_e, songId: string, fileName: string, bytes: Uint8Array) =>
      writeAudioBytes(songId, fileName, bytes)
  );

  ipcMain.handle('library:readTabBytes', (_e, songId: string): Uint8Array | null => {
    const meta = getSong(songId);
    if (!meta?.tabFile) return null;
    const filePath = getSongFilePath(songId, meta.tabFile);
    if (!fs.existsSync(filePath)) return null;
    const buffer = fs.readFileSync(filePath);
    return new Uint8Array(buffer);
  });

  ipcMain.handle('library:getAudioUrl', (_e, songId: string): string | null => {
    const meta = getSong(songId);
    if (!meta?.audioFile) return null;
    const filePath = getSongFilePath(songId, meta.audioFile);
    if (!fs.existsSync(filePath)) return null;
    return `localtab://media/${encodeURIComponent(songId)}/${encodeURIComponent(meta.audioFile)}`;
  });

  ipcMain.handle('library:readAudioBytes', (_e, songId: string): Uint8Array | null => {
    const meta = getSong(songId);
    if (!meta?.audioFile) return null;
    const filePath = getSongFilePath(songId, meta.audioFile);
    if (!fs.existsSync(filePath)) return null;
    const buffer = fs.readFileSync(filePath);
    return new Uint8Array(buffer);
  });

  ipcMain.handle('library:autoSync', (_e, songId: string, barStartsMs: number[]) =>
    autoSyncSong(songId, barStartsMs)
  );

  ipcMain.handle(
    'library:updateMeta',
    (
      _e,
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
        >
      >
    ) => updateSongMeta(songId, patch)
  );

  ipcMain.handle('library:delete', (_e, songId: string) => deleteSong(songId));

  ipcMain.handle('library:reveal', (_e, songId?: string) => {
    const target = songId ? getSongDir(songId) : ensureLibraryDir();
    void shell.openPath(target);
  });

  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      return shell.openExternal(url);
    }
    return undefined;
  });
}

app.setName('LocalTab');

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    const appIcon = resolveAppIcon();
    if (appIcon) {
      app.dock.setIcon(appIcon);
    }
  }
  ensureLibraryDir();
  registerLocalTabProtocol();
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

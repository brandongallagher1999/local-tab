import type { SongsterrSearchResult } from './types';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

interface RawSongsterrSong {
  id?: number;
  songId?: number;
  title?: string;
  artist?: string | { name?: string };
  hasChords?: boolean;
  tracks?: Array<{ name?: string; instrument?: string }>;
}

export async function searchSongsterr(query: string): Promise<SongsterrSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = `https://www.songsterr.com/api/songs?pattern=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'LocalTab/0.1',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`Songsterr search returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as unknown;
  if (!Array.isArray(data)) return [];

  return (data as RawSongsterrSong[])
    .slice(0, 12)
    .map((item) => {
      const id = item.songId ?? item.id ?? 0;
      const artistName = typeof item.artist === 'string' ? item.artist : item.artist?.name ?? 'Unknown Artist';
      const title = item.title ?? 'Untitled';
      const slug = slugify(`${artistName} ${title}`);
      return {
        id,
        title,
        artist: artistName,
        url: id
          ? `https://www.songsterr.com/a/wsa/${slug}-tab-s${id}`
          : `https://www.songsterr.com/a/wa/search?pattern=${encodeURIComponent(trimmed)}`,
        hasChords: item.hasChords,
        tracks: Array.isArray(item.tracks)
          ? item.tracks.map((t) => t.instrument || t.name || '').filter(Boolean)
          : undefined,
      };
    })
    .filter((item) => item.id > 0);
}

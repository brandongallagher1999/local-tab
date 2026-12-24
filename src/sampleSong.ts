import type { SongMeta } from './types';

export const DEMO_SONG_ID = '__demo_neon_pulse__';

export const DEMO_SONG_META: SongMeta = {
  id: DEMO_SONG_ID,
  title: 'Garage Riff in E Minor (Demo)',
  artist: 'LocalTab Built-in',
  audioOffsetMs: 0,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

/**
 * Original multi-track alphaTex composition (Guitar, Bass, Drums)
 * so users can immediately test playback, count-in, metronome, looping,
 * speed changes, and track switching before adding their own .gp / .mp3 files.
 */
export const DEMO_ALPHATEX = `
\\title "Garage Riff in E Minor"
\\subtitle "Built-in LocalTab Demo"
\\artist "LocalTab"
\\tempo 116
.
\\track "Rhythm Guitar" "Gtr"
\\staff {tabs score}
\\instrument 30
\\tuning E4 B3 G3 D3 A2 E2
:4 0.6.8 0.6.8 3.6.8 0.6.8 5.6.8 0.6.8 3.6.8 0.6.8 |
1.6.8 1.6.8 1.5.8 3.5.8 3.6.8 3.6.8 5.5.8 3.5.8 |
0.6.8 0.6.8 3.6.8 5.6.8 7.6.8 5.6.8 3.6.8 0.6.8 |
3.6.4 3.6.8 5.6.8 2.5.4 2.5.4 |
(0.6 2.5 2.4).8 (0.6 2.5 2.4).8 r.8 (0.6 2.5 2.4).8 (3.6 5.5 5.4).8 r.8 (5.6 7.5 7.4).4 |
(1.6 3.5 3.4).8 (1.6 3.5 3.4).8 r.8 (1.6 3.5 3.4).8 (3.6 5.5 5.4).8 r.8 (5.6 7.5 7.4).4 |
(0.6 2.5 2.4).8 (0.6 2.5 2.4).8 r.8 (3.6 5.5 5.4).8 (5.6 7.5 7.4).8 (3.6 5.5 5.4).8 (0.6 2.5 2.4).4 |
(3.6 5.5 5.4).4 (2.5 4.4 4.3).4 (0.6 2.5 2.4).2 |

\\track "Bass Guitar" "Bass"
\\staff {tabs}
\\instrument 33
\\tuning G2 D2 A1 E1
:8 0.4 0.4 0.4 3.4 5.4 0.4 3.4 0.4 |
1.4 1.4 1.4 1.4 3.4 3.4 3.4 5.4 |
0.4 0.4 0.4 3.4 5.4 3.4 2.4 0.4 |
3.4 3.4 3.4 5.4 2.4 2.4 0.4 2.4 |
0.4 0.4 r 0.4 3.4 r 5.4 5.4 |
1.4 1.4 r 1.4 3.4 r 5.4 5.4 |
0.4 0.4 r 3.4 5.4 3.4 0.4 0.4 |
3.4 3.4 2.4 2.4 0.4.2 |

\\track "Drums" "Drums"
\\staff {score}
\\instrument percussion
:8 (36 42) 42 (38 42) 42 (36 42) (36 42) (38 42) 42 |
(36 42) 42 (38 42) 42 (36 42) 42 (38 42) 46 |
(36 42) 42 (38 42) 42 (36 42) (36 42) (38 42) 42 |
(36 42) 42 (38 42) 42 (38 42) 38 47 45 |
(36 49) 42 (38 42) 42 (36 42) 42 (38 42) 42 |
(36 42) 42 (38 42) 42 (36 42) 42 (38 42) 46 |
(36 49) 42 (38 42) 42 (36 42) (36 42) (38 42) 42 |
(36 42) 42 (38 42) 42 (36 49).2 |
`;

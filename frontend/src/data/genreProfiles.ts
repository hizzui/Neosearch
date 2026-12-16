/**
 * Sonic profiles and tags for each genre in the Neosearch graph.
 * Keyed by lowercase genre name so descriptions never drift from catalog IDs.
 */

export interface GenreProfile {
  tags: string[];
  blurb: string;
}

export const GENRE_PROFILES_BY_NAME: Record<string, GenreProfile> = {
  synthwave: {
    tags: ['synthwave', 'retrowave', 'analog synths'],
    blurb:
      'Built on pulsing arpeggios, gated drums, and warm analog leads. A strong entry point if you want neon-drenched melodies that bridge into Vaporwave, Cyberpunk, and Industrial.',
  },
  vaporwave: {
    tags: ['vaporwave', 'plunderphonics', 'lo-fi'],
    blurb:
      'Slowed-down samples, lush reverb, and late-night mallsoft textures. Ideal when you want hypnotic, nostalgic grooves with direct bridges to Chillwave and Synthwave.',
  },
  darkwave: {
    tags: ['darkwave', 'goth synth', 'coldwave'],
    blurb:
      'Moody minor-key synths paired with shadowy vocals and steady drum machines. Connects naturally into Industrial, Cyberpunk, and Acid House.',
  },
  industrial: {
    tags: ['industrial', 'post-industrial', 'mechanical'],
    blurb:
      'Metallic percussion, stark distortion, and driving rhythms. A central hub in the graph connecting Synthwave, Darkwave, Techno, Acid House, and EBM.',
  },
  glitch: {
    tags: ['glitch', 'idm', 'micro-beats'],
    blurb:
      'Fractured percussion, digital artifacts, and intricate rhythmic shifts. Ideal if you like adventurous production linking Vaporwave, Cyberpunk, Industrial, and Harsh Noise.',
  },
  cyberpunk: {
    tags: ['cyberpunk', 'darksynth', 'dystopian'],
    blurb:
      'Aggressive basslines, distorted arps, and cinematic tension. Sits right between Synthwave melody, Darkwave atmosphere, and Glitch percussion.',
  },
  chillwave: {
    tags: ['chillwave', 'dream pop', 'sun-bleached'],
    blurb:
      'Hazy tape-warped chords, soft vocal chops, and relaxed grooves. Great for laid-back focus while linking smoothly to Vaporwave, Ambient, and Drone.',
  },
  techno: {
    tags: ['techno', 'club', 'four-on-the-floor'],
    blurb:
      'Relentless four-on-the-floor momentum, crisp percussion, and hypnotic synth hooks. Anchors the rhythmic core linking Industrial, Acid House, Minimal, and Synthwave.',
  },
  'acid house': {
    tags: ['acid house', 'tb-303', 'rave'],
    blurb:
      'Squelchy 303 basslines and classic warehouse grooves built to move. Sits directly alongside Techno, Industrial, EBM, and Post-Punk.',
  },
  ebm: {
    tags: ['ebm', 'electronic body', 'stomping'],
    blurb:
      'Sequenced basslines, punchy snare hits, and militant club energy. Bridges Industrial textures with Acid House drive, Harsh Noise, and Noise Rock.',
  },
  'harsh noise': {
    tags: ['harsh noise', 'experimental', 'wall of sound'],
    blurb:
      'Raw feedback, saturated textures, and unfiltered sonic abrasion. Connects the outer experimental edge with Glitch, EBM, and Ambient.',
  },
  ambient: {
    tags: ['ambient', 'soundscape', 'atmospheric'],
    blurb:
      'Spacious pads, subtle field recordings, and unhurried harmonic drift. Offers a calm counterweight linking Chillwave, Cyberpunk, Drone, and Harsh Noise.',
  },
  drone: {
    tags: ['drone', 'sustained', 'minimalist'],
    blurb:
      'Deep sustained tones, slow harmonic shifts, and meditative sub-bass weight. Bridges Ambient stillness with Minimal pulse and Chillwave warmth.',
  },
  minimal: {
    tags: ['minimal', 'microhouse', 'stripped'],
    blurb:
      'Precision grooves where every click, sub-bass pulse, and silence counts. Connects tightly with Techno, Drone, and Post-Punk.',
  },
  'post-punk': {
    tags: ['post-punk', 'angular guitar', 'driving bass'],
    blurb:
      'Taut basslines, chiming guitars, and stark rhythmic urgency. Forms the guitar-driven edge connecting Acid House, Minimal, and Noise Rock.',
  },
  'noise rock': {
    tags: ['noise rock', 'feedback guitar', 'raw'],
    blurb:
      'Abrasive guitar distortion, pounding drums, and high-voltage dissonance. Bridges Post-Punk drive with EBM and experimental electronics.',
  },
};

export function getGenreProfile(_genreId: string, genreName: string): GenreProfile {
  const key = genreName.trim().toLowerCase();
  return (
    GENRE_PROFILES_BY_NAME[key] || {
      tags: [key || 'electronic', 'discovery', 'graph'],
      blurb: `${genreName} blends distinctive rhythm and texture with adjacent scenes across the Neosearch graph.`,
    }
  );
}

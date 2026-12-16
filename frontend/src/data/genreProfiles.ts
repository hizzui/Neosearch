/**
 * Sonic profiles and tags for each genre in the Neosearch graph.
 * Used to generate editorial blurbs and similarity explanations in Today's Pick.
 */

export interface GenreProfile {
  tags: string[];
  blurb: string;
}

export const GENRE_PROFILES: Record<string, GenreProfile> = {
  '0': {
    tags: ['synthwave', 'retrowave', 'analog synths'],
    blurb:
      'Built on pulsing arpeggios, gated drums, and warm analog leads. A strong entry point if you want neon-drenched melodies that bridge into Darkwave, Cyberpunk, and Vaporwave.',
  },
  '1': {
    tags: ['vaporwave', 'plunderphonics', 'lo-fi'],
    blurb:
      'Slowed-down samples, lush reverb, and late-night mallsoft textures. Ideal when you want hypnotic, nostalgic grooves with direct bridges to Chillwave and Synthwave.',
  },
  '2': {
    tags: ['cyberpunk', 'darksynth', 'dystopian'],
    blurb:
      'Aggressive basslines, distorted arps, and cinematic tension. Sits right between Synthwave melody and Industrial grit for high-energy night sessions.',
  },
  '3': {
    tags: ['industrial', 'post-industrial', 'mechanical'],
    blurb:
      'Metallic percussion, stark distortion, and driving rhythms. A central hub in the graph connecting Cyberpunk, EBM, Techno, and Harsh Noise.',
  },
  '4': {
    tags: ['darkwave', 'goth synth', 'coldwave'],
    blurb:
      'Moody minor-key synths paired with shadowy vocals and steady drum machines. Connects naturally into Post-Punk, Shoegaze, and Synthwave.',
  },
  '5': {
    tags: ['techno', 'club', 'hypnotic'],
    blurb:
      'Relentless four-on-the-floor momentum, crisp percussion, and stripped-back synth hooks. Anchors the rhythmic core linking Acid House, Minimal, and Industrial.',
  },
  '6': {
    tags: ['chillwave', 'dream pop', 'sun-bleached'],
    blurb:
      'Hazy tape-warped chords, soft vocal chops, and relaxed grooves. Great for laid-back focus while linking smoothly to Vaporwave and Ambient.',
  },
  '7': {
    tags: ['ebm', 'electronic body', 'stomping'],
    blurb:
      'Sequenced basslines, punchy snare hits, and militant club energy. Bridges Industrial textures with Techno drive and Darkwave atmosphere.',
  },
  '8': {
    tags: ['harsh noise', 'experimental', 'wall of sound'],
    blurb:
      'Raw feedback, saturated textures, and unfiltered sonic abrasion. Connects the outer experimental edge with Glitch and Industrial.',
  },
  '9': {
    tags: ['glitch', 'idm', 'micro-beats'],
    blurb:
      'Fractured percussion, digital artifacts, and intricate rhythmic shifts. Ideal if you like adventurous production linking Ambient, Cyberpunk, and Harsh Noise.',
  },
  '10': {
    tags: ['acid house', 'tb-303', 'rave'],
    blurb:
      'Squelchy 303 basslines and classic warehouse grooves built to move. Sits directly alongside Techno, Minimal, and Electro.',
  },
  '11': {
    tags: ['ambient', 'soundscape', 'atmospheric'],
    blurb:
      'Spacious pads, subtle field recordings, and unhurried harmonic drift. Offers a calm counterweight linking Chillwave, Glitch, and Shoegaze.',
  },
  '12': {
    tags: ['minimal', 'microhouse', 'stripped'],
    blurb:
      'Precision grooves where every click, sub-bass pulse, and silence counts. Connects tightly with Techno and Acid House.',
  },
  '13': {
    tags: ['electro', 'vocoder', 'breakbeat'],
    blurb:
      'Syncopated 808 beats, robotic basslines, and crisp sci-fi melodies. A rhythmic bridge between Acid House, Cyberpunk, and Techno.',
  },
  '14': {
    tags: ['post-punk', 'angular guitar', 'driving bass'],
    blurb:
      'Taut basslines, chiming guitars, and stark rhythmic urgency. Forms the guitar-driven edge connecting Darkwave and Shoegaze.',
  },
  '15': {
    tags: ['shoegaze', 'wall of guitars', 'ethereal'],
    blurb:
      'Swirling fuzz pedals, buried vocals, and cavernous reverb. Bridges Post-Punk emotion with Ambient texture and Darkwave haze.',
  },
};

export function getGenreProfile(genreId: string, genreName: string): GenreProfile {
  return (
    GENRE_PROFILES[genreId] || {
      tags: [genreName.toLowerCase(), 'electronic', 'discovery'],
      blurb: `${genreName} blends distinctive rhythm and texture with adjacent scenes across the Neosearch graph.`,
    }
  );
}

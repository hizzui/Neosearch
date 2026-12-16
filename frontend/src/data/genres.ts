export interface Genre {
  id: string;
  name: string;
  popularity: number; // 1 to 10 (normalized to 0-100 in UI)
  connections: string[];
}

export const GENRES: Genre[] = [
  { id: '0', name: 'Synthwave', popularity: 8, connections: ['1', '3', '5', '7'] },
  { id: '1', name: 'Vaporwave', popularity: 7, connections: ['0', '2', '4', '6'] },
  { id: '2', name: 'Darkwave', popularity: 6, connections: ['1', '3', '5', '8'] },
  { id: '3', name: 'Industrial', popularity: 7, connections: ['0', '2', '4', '7', '8', '9'] },
  { id: '4', name: 'Glitch', popularity: 6, connections: ['1', '3', '5', '10'] },
  { id: '5', name: 'Cyberpunk', popularity: 8, connections: ['0', '2', '4', '6', '11'] },
  { id: '6', name: 'Chillwave', popularity: 7, connections: ['1', '5', '7', '11', '12'] },
  { id: '7', name: 'Techno', popularity: 9, connections: ['0', '3', '6', '8', '13'] },
  { id: '8', name: 'Acid House', popularity: 6, connections: ['2', '3', '7', '9', '14'] },
  { id: '9', name: 'EBM', popularity: 5, connections: ['3', '8', '10', '15'] },
  { id: '10', name: 'Harsh Noise', popularity: 4, connections: ['4', '9', '11'] },
  { id: '11', name: 'Ambient', popularity: 7, connections: ['5', '6', '10', '12'] },
  { id: '12', name: 'Drone', popularity: 5, connections: ['6', '11', '13'] },
  { id: '13', name: 'Minimal', popularity: 6, connections: ['7', '12', '14'] },
  { id: '14', name: 'Post-Punk', popularity: 7, connections: ['8', '13', '15'] },
  { id: '15', name: 'Noise Rock', popularity: 5, connections: ['9', '14'] },
];

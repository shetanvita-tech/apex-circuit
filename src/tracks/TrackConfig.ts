/**
 * The three original circuits. Points are authored as [x, y, z] control points
 * for a closed centripetal Catmull-Rom spline. Track geometry, colliders,
 * checkpoints and the AI racing line are all derived from this single source.
 */

import * as THREE from 'three';

export type TreeStyle = 'pine' | 'palm' | 'none';

export interface TrackTheme {
  skyTop: number;
  skyBottom: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  ground: number;
  verge: number;
  road: number;
  accent: number;
  water: boolean;
  tree: TreeStyle;
}

export interface TrackConfig {
  id: string;
  name: string;
  subtitle: string;
  location: string;
  description: string;
  width: number;
  corners: number;
  /** Relative difficulty label shown in the UI. */
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  theme: TrackTheme;
  points: Array<[number, number, number]>;
}

export const TRACKS: TrackConfig[] = [
  {
    id: 'coastal',
    name: 'Coastal Circuit',
    subtitle: 'Sunset Grand Prix',
    location: 'Cape Aurora, Portugal',
    description:
      'A fast coastal road that hugs the cliffs above the Atlantic. Two long full-throttle straights bookend a technical middle sector, with a late-apex right-hander that rewards brave braking.',
    width: 13,
    corners: 14,
    difficulty: 'Beginner',
    theme: {
      skyTop: 0x2a3f66,
      skyBottom: 0xf1b37a,
      fog: 0xd9c0a8,
      fogNear: 180,
      fogFar: 900,
      sunColor: 0xffd9a0,
      sunIntensity: 3.1,
      hemiSky: 0xffd9b0,
      hemiGround: 0x5a4a3a,
      ground: 0xc9b18a,
      verge: 0xcdb489,
      road: 0x2c2d31,
      accent: 0xe0a24a,
      water: true,
      tree: 'palm',
    },
    // The array is cyclically rotated so the first control point sits in the
    // middle of the opening straight. The closing segment then arrives along
    // the same straight, giving a clean start/finish instead of a kink.
    points: [
      [0, 0, 75],
      [0, 0, 150],
      [15, 0.4, 280],
      [70, 1.2, 360],
      [170, 1.8, 390],
      [260, 1.4, 350],
      [290, 0.7, 255],
      [260, 0.4, 160],
      [320, 0.2, 80],
      [410, 0, 50],
      [480, 0.4, 110],
      [500, 0.9, 210],
      [450, 1.6, 290],
      [370, 1.3, 340],
      [330, 0.9, 420],
      [230, 0.5, 450],
      [120, 0.3, 430],
      [30, 0.6, 370],
      [-50, 1.0, 280],
      [-85, 0.8, 160],
      [-70, 0.5, 70],
      [-80, 0.2, 0],
      // Final hairpin: a wide 180-degree loop from the cliffside road onto
      // the start/finish straight. Generous radius keeps it raceable for AI.
      [-90, 0.1, -60],
      [-75, 0, -95],
      [-40, 0, -110],
      [-5, 0, -95],
      [0, 0, -55],
      [0, 0, -20],
      [0, 0, 0],
    ],
  },
  {
    id: 'forest',
    name: 'Forest Circuit',
    subtitle: 'Ridgeline Rally',
    location: 'Blackpine Valley, Austria',
    description:
      'A rollercoaster through dense pine forest. Constant elevation change unloads the suspension over crests while a sequence of blind S-curves punishes anyone who brakes too late.',
    width: 12,
    corners: 16,
    difficulty: 'Intermediate',
    theme: {
      skyTop: 0x4d6f8a,
      skyBottom: 0xcfdfd8,
      fog: 0xaebfae,
      fogNear: 90,
      fogFar: 520,
      sunColor: 0xfff1cf,
      sunIntensity: 2.5,
      hemiSky: 0xbfd2e0,
      hemiGround: 0x2f3b26,
      ground: 0x415a33,
      verge: 0x3c5030,
      road: 0x34363a,
      accent: 0x7fb069,
      water: false,
      tree: 'none',
    },
    // Rotated: the grid sits mid-straight with the final corner well behind it.
    points: [
      [0, 1, 55],
      [0, 2, 110],
      [-25, 5, 200],
      [-90, 9, 250],
      [-170, 14, 240],
      [-220, 18, 170],
      [-200, 22, 80],
      [-115, 24, 40],
      [-60, 26, -20],
      [-90, 28, -100],
      [-170, 30, -130],
      [-230, 28, -80],
      [-260, 24, 20],
      [-320, 20, 80],
      [-400, 16, 60],
      [-460, 14, -20],
      [-450, 12, -120],
      [-380, 10, -190],
      [-290, 9, -210],
      [-210, 8, -170],
      [-140, 7, -210],
      [-60, 5, -190],
      [10, 3, -140],
      [0, 0.6, -90],
      [0, 0, 0],
    ],
  },
  {
    id: 'grand-prix',
    name: 'Apex Grand Prix',
    subtitle: 'International Raceway',
    location: 'Apex Park, Italy',
    description:
      'A purpose-built grade-one circuit with a kilometre-long main straight, a tight hairpin and a high-speed chicane. Grandstands, a pit lane and painted run-off make this the home of the championship finale.',
    width: 15,
    corners: 12,
    difficulty: 'Advanced',
    theme: {
      skyTop: 0x6aa4d6,
      skyBottom: 0xdce9f4,
      fog: 0xc6d6e4,
      fogNear: 220,
      fogFar: 1100,
      sunColor: 0xffffff,
      sunIntensity: 3.2,
      hemiSky: 0xbdd7ee,
      hemiGround: 0x55604a,
      ground: 0x5d6b4c,
      verge: 0x9aa0a6,
      road: 0x34353b,
      accent: 0xd8b25a,
      water: false,
      tree: 'none',
    },
    // Rotated: start/finish is in the middle of the main straight.
    points: [
      [0, 0, 120],
      [0, 0, 240],
      [20, 0, 340],
      [100, 0, 400],
      [220, 0, 400],
      [320, 0, 360],
      [360, 0, 280],
      [320, 0, 200],
      [240, 0, 160],
      [300, 0, 80],
      [400, 0, 40],
      [500, 0, 60],
      [560, 0, 140],
      [560, 0, 260],
      [500, 0, 340],
      [600, 0, 420],
      [700, 0, 420],
      [760, 0, 340],
      [740, 0, 240],
      [660, 0, 180],
      [700, 0, 80],
      [760, 0, 0],
      [700, 0, -80],
      [580, 0, -100],
      [460, 0, -70],
      [360, 0, -40],
      [260, 0, -60],
      [160, 0, -40],
      [80, 0, -10],
      [0, 0, 0],
    ],
  },
];

const curveCache = new Map<string, THREE.CatmullRomCurve3>();

export function createTrackCurve(track: TrackConfig): THREE.CatmullRomCurve3 {
  let curve = curveCache.get(track.id);
  if (!curve) {
    curve = new THREE.CatmullRomCurve3(
      track.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      true,
      'centripetal',
      0.5,
    );
    curveCache.set(track.id, curve);
  }
  return curve;
}

export function trackLengthMeters(track: TrackConfig): number {
  return createTrackCurve(track).getLength();
}

export function getTrackById(id: string): TrackConfig {
  return TRACKS.find((t) => t.id === id) ?? TRACKS[0];
}

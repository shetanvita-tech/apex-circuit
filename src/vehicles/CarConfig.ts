/**
 * Car roster. Every car shares the same arcade vehicle controller but has its
 * own mass, suspension, grip, aero and drivetrain tuning.
 */

export type CarCategory = 'Sports Car' | 'Supercar' | 'GT Racing' | 'Formula';
export type DriveLayout = 'RWD' | 'AWD';
export type CarStyle = 'coupe' | 'super' | 'gt' | 'formula';

export interface CarPhysicsConfig {
  massKg: number;
  chassisHalf: { x: number; y: number; z: number };
  wheelRadius: number;
  wheelWidth: number;
  /** Half wheelbase (front axle at +z). */
  wheelBaseZ: number;
  /** Half track width. */
  trackX: number;
  /** Wheel connection height relative to the chassis centre (negative = low). */
  connectionY: number;
  suspensionRest: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  maxSuspensionForce: number;
  frictionSlip: number;
  /** Force per driven wheel, newtons. */
  engineForcePerWheel: number;
  reverseForcePerWheel: number;
  brakeForcePerWheel: number;
  handbrakeForce: number;
  maxSteerLow: number;
  steerSpeedDrop: number;
  steerLerp: number;
  maxSpeedKmh: number;
  downforce: number;
  linearDamping: number;
  angularDamping: number;
  drive: DriveLayout;
}

export interface CarConfig {
  id: string;
  name: string;
  category: CarCategory;
  tagline: string;
  description: string;
  style: CarStyle;
  paint: number;
  accent: number;
  interior: number;
  /**
   * Optional GLB body. Leave undefined to use the procedural mesh. Wheels,
   * suspension and physics still come from the shared vehicle controller.
   */
  modelUrl?: string;
  /**
   * Extra yaw (radians) applied to the GLB before fitting so its nose points
   * along +Z. Use Math.PI / 2 or -Math.PI / 2 for models authored sideways.
   */
  modelYaw?: number;
  stats: {
    topSpeed: number;
    acceleration: number;
    handling: number;
    braking: number;
  };
  gearCount: number;
  idleRpm: number;
  redlineRpm: number;
  physics: CarPhysicsConfig;
}

const BASE_SUSPENSION = {
  suspensionRest: 0.26,
  suspensionStiffness: 120,
  suspensionCompression: 12,
  suspensionRelaxation: 13,
  maxSuspensionTravel: 0.22,
  maxSuspensionForce: 1e6,
  connectionY: -0.24,
} as const;

export const CARS: CarConfig[] = [
  {
    id: 'vantage-rs',
    name: 'Vantage RS',
    category: 'Sports Car',
    tagline: 'The balanced all-rounder',
    description:
      'A rear-wheel-drive grand tourer with a naturally aspirated flat-six. Predictable turn-in, forgiving mid-corner balance and a soundtrack that rewards commitment.',
    style: 'coupe',
    paint: 0xb99a4a,
    accent: 0x1b1d22,
    interior: 0x14161a,
    modelUrl: '/models/Camaro.glb',
    stats: { topSpeed: 62, acceleration: 58, handling: 66, braking: 64 },
    gearCount: 6,
    idleRpm: 950,
    redlineRpm: 7800,
    physics: {
      ...BASE_SUSPENSION,
      massKg: 1180,
      chassisHalf: { x: 0.92, y: 0.3, z: 2.05 },
      wheelRadius: 0.36,
      wheelWidth: 0.28,
      wheelBaseZ: 1.32,
      trackX: 0.86,
      frictionSlip: 10.5,
      engineForcePerWheel: 4300,
      reverseForcePerWheel: 2300,
      brakeForcePerWheel: 2800,
      handbrakeForce: 3200,
      maxSteerLow: 0.55,
      steerSpeedDrop: 0.036,
      steerLerp: 9,
      maxSpeedKmh: 252,
      downforce: 1.9,
      linearDamping: 0.03,
      angularDamping: 0.85,
      drive: 'RWD',
    },
  },
  {
    id: 'stratos-gt',
    name: 'Stratos GT',
    category: 'Supercar',
    tagline: 'All-wheel-drive hypercar pace',
    description:
      'A twin-turbo V8 hybrid supercar with active all-wheel drive. Devastating straight-line speed, huge carbon brakes and enough aero to keep the chassis planted.',
    style: 'super',
    paint: 0xa61e2a,
    accent: 0x0e0f12,
    interior: 0x101216,
    modelUrl: '/models/MUSCLE_CAR.glb',
    stats: { topSpeed: 88, acceleration: 82, handling: 74, braking: 76 },
    gearCount: 7,
    idleRpm: 1000,
    redlineRpm: 8500,
    physics: {
      ...BASE_SUSPENSION,
      massKg: 1320,
      chassisHalf: { x: 0.95, y: 0.28, z: 2.15 },
      wheelRadius: 0.35,
      wheelWidth: 0.32,
      wheelBaseZ: 1.38,
      trackX: 0.9,
      frictionSlip: 11.5,
      engineForcePerWheel: 2950,
      reverseForcePerWheel: 2500,
      brakeForcePerWheel: 3100,
      handbrakeForce: 3400,
      maxSteerLow: 0.52,
      steerSpeedDrop: 0.032,
      steerLerp: 10,
      maxSpeedKmh: 318,
      downforce: 2.7,
      linearDamping: 0.028,
      angularDamping: 0.9,
      drive: 'AWD',
    },
  },
  {
    id: 'endurance-gt3',
    name: 'Endurance GT3',
    category: 'GT Racing',
    tagline: 'Built for lap records',
    description:
      'A purpose-built GT3 racer: sequential gearbox, race slicks and a massive rear wing. Lower top speed than the supercar, but enormous cornering grip and braking stability.',
    style: 'gt',
    paint: 0xe7e4dc,
    accent: 0x1f4f9c,
    interior: 0x12141a,
    modelUrl: '/models/pickup_001_GLB.glb',
    stats: { topSpeed: 76, acceleration: 70, handling: 92, braking: 92 },
    gearCount: 6,
    idleRpm: 1100,
    redlineRpm: 8200,
    physics: {
      ...BASE_SUSPENSION,
      massKg: 1250,
      chassisHalf: { x: 0.98, y: 0.3, z: 2.1 },
      wheelRadius: 0.37,
      wheelWidth: 0.34,
      wheelBaseZ: 1.42,
      trackX: 0.94,
      frictionSlip: 12.8,
      engineForcePerWheel: 4650,
      reverseForcePerWheel: 2400,
      brakeForcePerWheel: 3250,
      handbrakeForce: 3500,
      maxSteerLow: 0.52,
      steerSpeedDrop: 0.03,
      steerLerp: 11,
      maxSpeedKmh: 286,
      downforce: 3.6,
      linearDamping: 0.03,
      angularDamping: 0.95,
      drive: 'RWD',
    },
  },
  {
    id: 'falcon-f1',
    name: 'BZR 5',
    category: 'Formula',
    tagline: 'Open-wheel, no compromises',
    description:
      'A lightweight open-wheel single-seater. Electrifying acceleration, immense aerodynamic downforce and razor-sharp steering — but it punishes clumsy inputs.',
    style: 'formula',
    paint: 0x171a20,
    accent: 0xd8b25a,
    interior: 0x0b0c0f,
    modelUrl: '/models/fsae_car.glb',
    // The FSAE GLB is authored length-along-X; rotate it so its nose points +Z.
    modelYaw: Math.PI / 2,
    stats: { topSpeed: 95, acceleration: 94, handling: 88, braking: 92 },
    gearCount: 8,
    idleRpm: 1400,
    redlineRpm: 12000,
    physics: {
      ...BASE_SUSPENSION,
      massKg: 790,
      chassisHalf: { x: 0.74, y: 0.24, z: 2.2 },
      wheelRadius: 0.34,
      wheelWidth: 0.3,
      wheelBaseZ: 1.62,
      trackX: 0.88,
      connectionY: -0.18,
      suspensionRest: 0.18,
      suspensionStiffness: 150,
      suspensionCompression: 10,
      suspensionRelaxation: 11,
      maxSuspensionTravel: 0.16,
      frictionSlip: 13.5,
      engineForcePerWheel: 4700,
      reverseForcePerWheel: 2000,
      brakeForcePerWheel: 3400,
      handbrakeForce: 3300,
      maxSteerLow: 0.5,
      steerSpeedDrop: 0.028,
      steerLerp: 12,
      maxSpeedKmh: 332,
      downforce: 5.2,
      linearDamping: 0.025,
      angularDamping: 0.9,
      drive: 'RWD',
    },
  },
];

export function getCarById(id: string): CarConfig {
  return CARS.find((car) => car.id === id) ?? CARS[0];
}

/** Body origin height above the road at rest. */
export function rideHeight(car: CarConfig): number {
  return car.physics.wheelRadius + car.physics.suspensionRest - car.physics.connectionY;
}

import * as THREE from 'three';
import {
  DIFFICULTY_SETTINGS,
  RACE_LAPS,
  RACE_TIME_LIMIT_SECONDS,
  TOTAL_RACERS,
  type Difficulty,
  type GraphicsSettings,
} from '../config/GameConfig';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Track } from '../tracks/Track';
import type { CarConfig } from '../vehicles/CarConfig';
import { CARS, getCarById } from '../vehicles/CarConfig';
import { Vehicle } from '../vehicles/Vehicle';
import { LapManager, type LapState } from './LapManager';
import { AIController, type AIProfile } from '../ai/AIController';
import type { CameraManager } from '../camera/CameraManager';
import type { InputManager } from '../input/InputManager';
import { EffectsSystem } from '../systems/EffectsSystem';
import { audioManager } from '../audio/AudioManager';
import { gameEvents } from '../core/EventBus';
import { gameStore, type HudState, type RaceResultRow, type RaceResults } from '../store/GameStore';
import { formatTime } from '../utils/MathUtils';

export interface Racer {
  id: string;
  name: string;
  car: CarConfig;
  vehicle: Vehicle;
  isPlayer: boolean;
  ai: AIController | null;
  state: LapState;
  flippedTime: number;
  resetCooldown: number;
}

export interface RaceManagerOptions {
  scene: THREE.Scene;
  physics: PhysicsWorld;
  track: Track;
  camera: CameraManager;
  input: InputManager;
  playerCarId: string;
  difficulty: Difficulty;
  settings: GraphicsSettings;
}

const AI_NAMES = ['K. Moreau', 'D. Rossi', 'A. Nakamura'];
const AI_PROFILES: AIProfile[] = [
  { name: 'K. Moreau', lineOffset: -1.1, phase: 0.6, aggression: 0.8 },
  { name: 'D. Rossi', lineOffset: 1.3, phase: 2.4, aggression: 0.95 },
  { name: 'A. Nakamura', lineOffset: 0.2, phase: 4.1, aggression: 0.7 },
];

/**
 * Owns one race: grid, countdown, cars, AI, lap validation, positions,
 * effects and the final classification.
 */
export class RaceManager {
  readonly track: Track;
  readonly physics: PhysicsWorld;
  readonly scene: THREE.Scene;
  readonly camera: CameraManager;
  readonly input: InputManager;
  readonly difficulty: Difficulty;
  readonly playerCar: CarConfig;
  readonly racers: Racer[] = [];
  readonly lapManager: LapManager;
  readonly player: Racer;

  private effects: EffectsSystem;
  private preTime = 0;
  private raceTime = 0;
  private started = false;
  private finished = false;
  private countdownText = '3';
  private lastCountdownText = '';
  private hudTimer = 0;
  private lastPosition = 0;
  private playerTrackY = 0;
  private playerOffTrack = false;

  constructor(options: RaceManagerOptions) {
    this.track = options.track;
    this.physics = options.physics;
    this.scene = options.scene;
    this.camera = options.camera;
    this.input = options.input;
    this.difficulty = options.difficulty;
    this.playerCar = getCarById(options.playerCarId);
    this.lapManager = new LapManager(options.track, RACE_LAPS);
    this.effects = new EffectsSystem(options.scene, options.settings.smoke);

    const grid = this.track.getGridSlots(TOTAL_RACERS, this.playerCar.physics.wheelRadius + this.playerCar.physics.suspensionRest - this.playerCar.physics.connectionY);

    // Pick three distinct opponents from the rest of the roster.
    const opponents = CARS.filter((car) => car.id !== this.playerCar.id).slice(0, 3);
    const difficultySettings = DIFFICULTY_SETTINGS[this.difficulty];

    const aiRacers: Racer[] = opponents.map((car, index) => {
      const slot = grid[index];
      const vehicle = new Vehicle({
        car,
        scene: options.scene,
        physics: options.physics,
        name: AI_NAMES[index] ?? `Rival ${index + 1}`,
        isPlayer: false,
        performanceScale: difficultySettings.speedScale,
        headlights: false,
      });
      vehicle.reset(slot.position.x, slot.position.y, slot.position.z, slot.yaw);
      const nearest = this.track.nearest(slot.position, -1);
      const state = this.lapManager.register(`ai-${index}`, nearest.progress, nearest.index, 0);
      const ai = new AIController(vehicle, this.track, AI_PROFILES[index], this.difficulty);
      const racer: Racer = {
        id: `ai-${index}`,
        name: vehicle.name,
        car,
        vehicle,
        isPlayer: false,
        ai,
        state,
        flippedTime: 0,
        resetCooldown: 0,
      };
      ai.onRecover = () => this.recoverRacer(racer, false);
      return racer;
    });

    const playerSlot = grid[3];
    const playerVehicle = new Vehicle({
      car: this.playerCar,
      scene: options.scene,
      physics: options.physics,
      name: 'You',
      isPlayer: true,
      performanceScale: 1,
      headlights: options.settings.headlights,
    });
    playerVehicle.reset(
      playerSlot.position.x,
      playerSlot.position.y,
      playerSlot.position.z,
      playerSlot.yaw,
    );
    playerVehicle.onShift = () => audioManager.shift();
    const playerNearest = this.track.nearest(playerSlot.position, -1);
    const playerState = this.lapManager.register(
      'player',
      playerNearest.progress,
      playerNearest.index,
      0,
    );
    const player: Racer = {
      id: 'player',
      name: 'You',
      car: this.playerCar,
      vehicle: playerVehicle,
      isPlayer: true,
      ai: null,
      state: playerState,
      flippedTime: 0,
      resetCooldown: 0,
    };

    this.racers.push(player, ...aiRacers);
    this.player = player;
    this.camera.setTarget(playerVehicle, options.physics, true);
    this.camera.setMode(gameStore.getState().save.camera, true);

    // Make sure the player is always visually distinguishable.
    this.lastCountdownText = '';
  }

  get playerVehicle(): Vehicle {
    return this.player.vehicle;
  }

  get isStarted(): boolean {
    return this.started;
  }

  get isFinished(): boolean {
    return this.finished;
  }

  get elapsed(): number {
    return this.raceTime;
  }

  private updateCountdown(): void {
    let text = '';
    let final = false;
    if (this.preTime < 1) {
      text = '3';
    } else if (this.preTime < 2) {
      text = '2';
    } else if (this.preTime < 3) {
      text = '1';
    } else if (this.preTime < 3.9) {
      text = 'GO!';
      final = true;
    }

    if (text !== this.lastCountdownText && text !== '') {
      this.lastCountdownText = text;
      audioManager.playCountdown(final);
      gameEvents.emit('race:countdown', { text, final });
    }
    this.countdownText = text;

    if (!this.started && this.preTime >= 3) {
      this.started = true;
      for (const racer of this.racers) {
        racer.state.lapStartTime = 0;
      }
      gameEvents.emit('race:started');
      audioManager.setEngineActive(true);
    }
  }

  fixedUpdate(dt: number): void {
    if (this.finished) return;

    if (!this.started) {
      this.preTime += dt;
      this.updateCountdown();
      // During countdown, zero all vehicle velocities so cars don't move,
      // and skip AI controller so opponents don't creep forward.
      for (const racer of this.racers) {
        racer.vehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        racer.vehicle.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      return;
    } else {
      this.raceTime += dt;
      if (this.countdownText && this.raceTime > 0.9) this.countdownText = '';
      if (this.raceTime >= RACE_TIME_LIMIT_SECONDS) {
        gameEvents.emit('race:warning', {
          text: 'Time limit reached — race classified',
          tone: 'warn',
        });
        this.finishRace();
        return;
      }
    }

    const playerControls = this.input.controls;

    for (const racer of this.racers) {
      const vehicle = racer.vehicle;

      if (racer.isPlayer) {
        if (this.player.state.finished) {
          vehicle.applyControls({ throttle: 0, brake: 0.5, steer: 0, handbrake: false });
        } else {
          vehicle.applyControls(playerControls);
        }
      } else if (racer.ai) {
        if (racer.state.finished) {
          vehicle.applyControls({ throttle: 0, brake: 0.55, steer: 0, handbrake: false });
        } else {
          const controls = racer.ai.update(
            dt,
            racer.state,
            this.racers.map((r) => ({ vehicle: r.vehicle, state: r.state })),
            this.player.state.totalProgress,
          );
          vehicle.applyControls(controls);
        }
      }

      vehicle.fixedUpdate(dt);
    }

    this.physics.step();

    for (const racer of this.racers) {
      racer.vehicle.postStep(dt);
    }

    if (this.started) {
      for (const racer of this.racers) {
        const update = this.lapManager.update(racer.id, racer.vehicle, this.raceTime, dt);
        if (racer.isPlayer) {
          this.handlePlayerLap(update);
        } else if (update.lapCompleted && racer.state.finished) {
          gameEvents.emit('race:warning', {
            text: `${racer.name} finished the race`,
            tone: 'info',
          });
        }
      }
    }

    // Recovery for flipped or fallen cars.
    for (const racer of this.racers) {
      racer.resetCooldown = Math.max(0, racer.resetCooldown - dt);
      const upY = racer.vehicle.up.y;
      const below = racer.vehicle.position.y < this.track.minY - 6;
      if (below || upY < 0.12) {
        racer.flippedTime += dt;
      } else {
        racer.flippedTime = Math.max(0, racer.flippedTime - dt * 2);
      }
      if (!racer.isPlayer && racer.resetCooldown <= 0 && (below || racer.flippedTime > 2.5)) {
        this.recoverRacer(racer, false);
      }
      if (racer.isPlayer && (below || racer.flippedTime > 3.2) && this.started) {
        this.recoverRacer(racer, true);
        racer.flippedTime = 0;
      }
    }
  }

  private handlePlayerLap(update: ReturnType<LapManager['update']>): void {
    if (update.lapCompleted) {
      const globalBest = gameStore.recordBestLap(
        this.track.config.id,
        this.playerCar.id,
        update.lapCompleted.time,
      );
      gameEvents.emit('race:lap', {
        lap: update.lapCompleted.lap,
        time: update.lapCompleted.time,
        best: update.lapCompleted.best,
        valid: true,
      });
      audioManager.playLap(true);
      if (globalBest) {
        gameEvents.emit('race:warning', {
          text: `New track record: ${formatTime(update.lapCompleted.time)}`,
          tone: 'success',
        });
      } else if (update.lapCompleted.best) {
        gameEvents.emit('race:warning', {
          text: `Personal best: ${formatTime(update.lapCompleted.time)}`,
          tone: 'info',
        });
      }
      if (this.player.state.finished) {
        this.finishRace();
      }
    } else if (update.lapInvalid) {
      audioManager.playLap(false);
      gameEvents.emit('race:warning', {
        text: 'Lap invalidated — checkpoint missed',
        tone: 'warn',
      });
    }
  }

  private finishRace(): void {
    if (this.finished) return;
    this.finished = true;
    audioManager.setEngineActive(false);
    const results = this.buildResults();
    gameEvents.emit('race:finished', results);
  }

  private sortedRacers(): Racer[] {
    return [...this.racers].sort((a, b) => {
      if (a.state.finished && b.state.finished) {
        return (a.state.finishTime ?? 0) - (b.state.finishTime ?? 0);
      }
      if (a.state.finished) return -1;
      if (b.state.finished) return 1;
      return b.state.totalProgress - a.state.totalProgress;
    });
  }

  getPosition(racer: Racer): number {
    return this.sortedRacers().indexOf(racer) + 1;
  }

  private buildResults(): RaceResults {
    const sorted = this.sortedRacers();
    const winner = sorted.find((racer) => racer.state.finished);
    const winnerTime = winner?.state.finishTime ?? null;

    const rows: RaceResultRow[] = sorted.map((racer, index) => ({
      position: index + 1,
      name: racer.name,
      carName: racer.car.name,
      carId: racer.car.id,
      isPlayer: racer.isPlayer,
      laps: racer.state.lap,
      totalTime: racer.state.finishTime,
      bestLap: racer.state.bestLap,
      gap:
        racer.state.finishTime !== null && winnerTime !== null && index > 0
          ? racer.state.finishTime - winnerTime
          : null,
    }));

    return {
      position: this.getPosition(this.player),
      totalTime: this.player.state.finishTime,
      bestLap: this.player.state.bestLap,
      rows,
      trackName: this.track.config.name,
      carName: this.playerCar.name,
      difficulty: this.difficulty,
    };
  }

  frameUpdate(dt: number): void {
    for (const racer of this.racers) {
      racer.vehicle.updateVisual(dt);
    }

    const state = this.player.state;
    this.playerTrackY = this.track.sampleAtProgress(state.progress).position.y;
    this.playerOffTrack = state.offTrack;

    this.effects.update(dt, this.player.vehicle, this.playerTrackY, state.offTrack);
    this.camera.update(dt);

    const vehicle = this.player.vehicle;
    audioManager.updateEngine(
      vehicle.rpm,
      vehicle.controls.throttle,
      vehicle.speedKmh,
      Math.max(vehicle.slip * 0.8, this.playerOffTrack ? 0.35 : 0),
    );

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.07;
      this.pushHud();
    }
  }

  private pushHud(): void {
    const state = this.player.state;
    const vehicle = this.player.vehicle;
    const position = this.getPosition(this.player);
    if (position !== this.lastPosition) {
      this.lastPosition = position;
      gameEvents.emit('race:position', { position });
    }

    const hud: HudState = {
      speed: Math.max(0, Math.round(vehicle.speedKmh)),
      gear: vehicle.gear,
      rpm: Math.round(vehicle.rpm),
      maxRpm: this.playerCar.redlineRpm,
      lap: Math.min(RACE_LAPS, state.lap + 1),
      totalLaps: RACE_LAPS,
      position,
      totalRacers: this.racers.length,
      lapTime: this.started ? Math.max(0, this.raceTime - state.lapStartTime) : 0,
      bestLap: state.bestLap,
      totalTime: this.raceTime,
      countdown: this.countdownText,
      drift: vehicle.drift,
      airborne: vehicle.airborne,
      invalidLap: state.invalid,
      wrongWay: state.wrongWay,
      trackProgress: state.progress,
      raceStarted: this.started,
      finished: state.finished,
      offTrack: state.offTrack,
    };
    gameStore.updateHud(hud);
  }

  resetPlayer(): void {
    if (!this.started || this.player.state.finished) return;
    this.recoverRacer(this.player, true);
    gameEvents.emit('race:warning', { text: 'Vehicle reset to the racing line', tone: 'info' });
  }

  private recoverRacer(racer: Racer, resetHint: boolean): void {
    const nearest = this.track.nearest(racer.vehicle.position, racer.state.hintIndex);
    const index = nearest.index;
    const sample = this.track.samples[index];
    const y =
      sample.position.y +
      racer.car.physics.wheelRadius +
      racer.car.physics.suspensionRest -
      racer.car.physics.connectionY +
      0.2;
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    racer.vehicle.reset(sample.position.x, y, sample.position.z, yaw);
    racer.resetCooldown = 2.5;
    racer.flippedTime = 0;
    if (resetHint) {
      this.lapManager.setHint(racer.id, index, index / this.track.samples.length);
      if (racer.isPlayer) this.camera.setTarget(racer.vehicle, this.physics, true);
    }
  }

  /** Called by the UI pause overlay / input handler. */
  setPlayerCamera(mode: Parameters<CameraManager['setMode']>[0]): void {
    this.camera.setMode(mode);
  }

  setGraphics(settings: GraphicsSettings): void {
    this.effects.setSmokeEnabled(settings.smoke);
  }

  getResults(): RaceResults {
    return this.buildResults();
  }

  getCountdownText(): string {
    return this.countdownText;
  }

  dispose(): void {
    this.effects.dispose();
    for (const racer of this.racers) {
      racer.vehicle.dispose();
    }
    this.racers.length = 0;
    gameStore.updateHud({ speed: 0, rpm: 0, drift: 0, countdown: '' });
  }
}

export function gapLabel(row: RaceResultRow): string {
  if (row.position === 1) return 'WINNER';
  if (row.totalTime !== null && row.gap !== null) return `+${row.gap.toFixed(3)}s`;
  return `${row.laps}/${RACE_LAPS} laps`;
}

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { COLLISION_GROUPS, interactionGroups } from '../config/GameConfig';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { DriveControls } from '../input/InputManager';
import { clamp, damp } from '../utils/MathUtils';
import { createCarVisual, type CarVisual } from './CarFactory';
import { disposeObject3D, fitModelToChassis, loadGLB } from '../rendering/ModelLoader';
import { rideHeight, type CarConfig } from './CarConfig';
import { gameEvents } from '../core/EventBus';

export const STEER_SIGN = -1;

export interface VehicleOptions {
  car: CarConfig;
  scene: THREE.Scene;
  physics: PhysicsWorld;
  name: string;
  isPlayer: boolean;
  paint?: number;
  accent?: number;
  performanceScale?: number;
  headlights?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const RIGHT = new THREE.Vector3(1, 0, 0);

export class Vehicle {
  readonly car: CarConfig;
  readonly name: string;
  readonly isPlayer: boolean;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly controller: RAPIER.DynamicRayCastVehicleController;
  readonly visual: CarVisual;
  readonly scene: THREE.Scene;

  controls: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  performanceScale: number;

  speedKmh = 0;
  forwardSpeed = 0;
  steerAngle = 0;
  rpm = 1000;
  gear = 'N';
  drift = 0;
  slip = 0;
  groundedWheels = 4;
  airborne = false;
  braking = false;
  reversing = false;
  private lastGear = 0;
  private previousSpeed = 0;
  private collisionCooldown = 0;
  private readonly physics: PhysicsWorld;
  private tempUp = new THREE.Vector3();
  private tempForward = new THREE.Vector3();
  private tempRight = new THREE.Vector3();
  private tempVelocity = new THREE.Vector3();
  private tempQuat = new THREE.Quaternion();
  private headlightSpots: THREE.SpotLight[] = [];
  private modelGeneration = 0;

  constructor(options: VehicleOptions) {
    this.car = options.car;
    this.name = options.name;
    this.isPlayer = options.isPlayer;
    this.scene = options.scene;
    this.physics = options.physics;
    this.performanceScale = options.performanceScale ?? 1;

    const physics = options.car.physics;
    const { world } = options.physics;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, -500, 0)
      .setLinearDamping(physics.linearDamping)
      .setAngularDamping(physics.angularDamping)
      .setCcdEnabled(true);
    this.body = world.createRigidBody(bodyDesc);

    // A deliberately low centre of mass keeps the arcade handling forgiving:
    // cars can lean and slide, but contact with a barrier or another car is far
    // less likely to send them into a barrel roll.
    const { x: hx, y: hy, z: hz } = physics.chassisHalf;
    const inertia = {
      x: (physics.massKg / 3) * (hy * hy + hz * hz),
      y: (physics.massKg / 3) * (hx * hx + hz * hz),
      z: (physics.massKg / 3) * (hx * hx + hy * hy),
    };
    const colliderDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setMassProperties(
        physics.massKg,
        { x: 0, y: -hy * 0.55, z: 0 },
        inertia,
        { x: 0, y: 0, z: 0, w: 1 },
      )
      .setFriction(0.35)
      .setRestitution(0)
      .setCollisionGroups(
        interactionGroups(COLLISION_GROUPS.CAR, COLLISION_GROUPS.WORLD | COLLISION_GROUPS.CAR),
      );
    this.collider = world.createCollider(colliderDesc, this.body);

    this.controller = new RAPIER.DynamicRayCastVehicleController(
      this.body,
      world.broadPhase,
      world.narrowPhase,
      world.bodies,
      world.colliders,
    );
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    const wheelPositions: Array<[number, number]> = [
      [-physics.trackX, physics.wheelBaseZ],
      [physics.trackX, physics.wheelBaseZ],
      [-physics.trackX, -physics.wheelBaseZ],
      [physics.trackX, -physics.wheelBaseZ],
    ];

    for (const [x, z] of wheelPositions) {
      this.controller.addWheel(
        { x, y: physics.connectionY, z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        physics.suspensionRest,
        physics.wheelRadius,
      );
      const i = this.controller.numWheels() - 1;
      this.controller.setWheelSuspensionStiffness(i, physics.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(i, physics.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(i, physics.suspensionRelaxation);
      this.controller.setWheelMaxSuspensionTravel(i, physics.maxSuspensionTravel);
      this.controller.setWheelMaxSuspensionForce(i, physics.maxSuspensionForce);
      this.controller.setWheelFrictionSlip(i, physics.frictionSlip);
      this.controller.setWheelSideFrictionStiffness(i, 1.0);
      this.controller.setWheelBrake(i, 0);
      this.controller.setWheelEngineForce(i, 0);
    }

    this.visual = createCarVisual(
      options.car,
      options.paint ?? options.car.paint,
      options.accent ?? options.car.accent,
    );
    options.scene.add(this.visual.root);

    if (options.car.modelUrl) this.loadExternalBody(options.car.modelUrl);
    if (options.headlights) this.addHeadlights();
  }

  /**
   * Optional GLB body swap. The procedural mesh stays visible until the model
   * is ready (and forever if the request fails), so a missing asset is never
   * fatal to a race.
   */
  private loadExternalBody(url: string): void {
    const generation = ++this.modelGeneration;
    loadGLB(url)
      .then((model) => {
        if (generation !== this.modelGeneration || !this.visual.root.parent) {
          disposeObject3D(model);
          return;
        }
        const p = this.car.physics;
        fitModelToChassis(model, {
          width: p.chassisHalf.x * 2,
          height: p.chassisHalf.y * 2,
          length: p.chassisHalf.z * 2,
          // GLB includes its own wheels, so put its tyre contact patch at the
          // body origin minus ride height (matches the procedural wheels).
          yOffset: -rideHeight(this.car),
          yaw: this.car.modelYaw ?? 0,
        });
        for (const child of [...this.visual.bodyGroup.children]) disposeObject3D(child);
        this.visual.bodyGroup.add(model);
        // Hide the procedural wheels so they don't overlap with any wheels
        // baked into the GLB model.
        for (const wheel of this.visual.wheels) wheel.pivot.visible = false;
      })
      .catch((error: unknown) => {
        console.warn('[apex] GLB body failed to load; using procedural mesh.', error);
      });
  }

  get rideHeight(): number {
    return rideHeight(this.car);
  }

  get position(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  get quaternion(): THREE.Quaternion {
    const r = this.body.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  }

  get forward(): THREE.Vector3 {
    return FORWARD.clone().applyQuaternion(this.quaternion).normalize();
  }

  get up(): THREE.Vector3 {
    return UP.clone().applyQuaternion(this.quaternion).normalize();
  }

  get right(): THREE.Vector3 {
    return RIGHT.clone().applyQuaternion(this.quaternion).normalize();
  }

  get world(): RAPIER.World {
    return this.physics.world;
  }

  addHeadlights(): void {
    if (this.headlightSpots.length > 0) return;
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight(0xfff0cf, 55, 90, 0.38, 0.6, 1.1);
      spot.position.set(side * 0.55, 0.15, this.car.physics.chassisHalf.z - 0.1);
      const target = new THREE.Object3D();
      target.position.set(side * 0.55, -0.4, 30);
      this.visual.root.add(target);
      spot.target = target;
      spot.castShadow = false;
      this.visual.root.add(spot);
      this.headlightSpots.push(spot);
    }
  }

  removeHeadlights(): void {
    for (const spot of this.headlightSpots) {
      spot.target.removeFromParent();
      spot.removeFromParent();
    }
    this.headlightSpots = [];
  }

  reset(x: number, y: number, z: number, yaw: number): void {
    const quaternion = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(
      { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w },
      true,
    );
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.wakeUp();
    this.steerAngle = 0;
    this.forwardSpeed = 0;
    this.speedKmh = 0;
    this.rpm = this.car.idleRpm;
    this.gear = 'N';
    this.drift = 0;
    this.slip = 0;
    this.previousSpeed = 0;
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  }

  /**
   * Applies driver/AI inputs to the raycast vehicle. Must run before
   * physicsWorld.step().
   */
  fixedUpdate(dt: number): void {
    const p = this.car.physics;
    if (this.body.isSleeping()) this.body.wakeUp();

    const forwardSpeed = this.controller.currentVehicleSpeed();
    this.forwardSpeed = forwardSpeed;
    const speedAbs = Math.abs(forwardSpeed);
    const speedKmh = speedAbs * 3.6;

    // Steering: speed sensitive and smoothed.
    const maxSteer = p.maxSteerLow / (1 + speedAbs * p.steerSpeedDrop);
    const targetSteer = this.controls.steer * maxSteer;
    this.steerAngle = damp(this.steerAngle, targetSteer, p.steerLerp, dt);
    this.controller.setWheelSteering(0, this.steerAngle * STEER_SIGN);
    this.controller.setWheelSteering(1, this.steerAngle * STEER_SIGN);

    const reversing = this.controls.brake > 0.05 && forwardSpeed < 0.6;
    this.reversing = reversing;

    const driven = p.drive === 'AWD' ? [0, 1, 2, 3] : [2, 3];
    for (let i = 0; i < 4; i++) {
      if (!driven.includes(i)) this.controller.setWheelEngineForce(i, 0);
    }

    let engineForce = 0;
    if (reversing) {
      engineForce = -p.reverseForcePerWheel * this.controls.brake;
    } else if (this.controls.throttle > 0.01) {
      const ratio = Math.min(1, speedKmh / p.maxSpeedKmh);
      const falloff = Math.max(0, 1 - Math.pow(ratio, 2.4));
      engineForce =
        p.engineForcePerWheel * this.controls.throttle * falloff * this.performanceScale;
    }
    for (const i of driven) {
      this.controller.setWheelEngineForce(i, engineForce);
    }

    const braking = this.controls.brake > 0.05 && !reversing;
    this.braking = braking || this.controls.handbrake;
    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      let brake = 0;
      let friction = p.frictionSlip;

      if (this.controls.handbrake && isRear) {
        brake = p.handbrakeForce;
        friction = 1.0;
      } else if (braking) {
        brake = p.brakeForcePerWheel * this.controls.brake * (isRear ? 0.9 : 1.1);
      } else if (this.controls.throttle < 0.05 && !reversing && speedKmh < 1.2) {
        brake = 260;
      }

      // A touch of rear-grip loss under full power keeps big cars playful.
      if (
        isRear &&
        this.controls.throttle > 0.75 &&
        speedKmh > 40 &&
        speedKmh < 150 &&
        this.controls.steer !== 0
      ) {
        friction *= 0.94;
      }

      this.controller.setWheelBrake(i, brake);
      this.controller.setWheelFrictionSlip(i, friction);
    }

    // Aerodynamic downforce (helps high-speed stability and corner grip).
    // Applied as an impulse: Rapier's addForce persists across steps, which
    // would accumulate into a crushing load if called every tick.
    this.tempQuat.set(
      this.body.rotation().x,
      this.body.rotation().y,
      this.body.rotation().z,
      this.body.rotation().w,
    );
    this.tempUp.copy(UP).applyQuaternion(this.tempQuat);
    const downforceImpulse = speedAbs * speedAbs * p.downforce * dt;
    if (downforceImpulse > 0.0001) {
      this.body.applyImpulse(
        {
          x: -this.tempUp.x * downforceImpulse,
          y: -this.tempUp.y * downforceImpulse,
          z: -this.tempUp.z * downforceImpulse,
        },
        true,
      );
    }

    // Raycast every wheel against the world. A zero-membership interaction
    // group would never match (the query itself needs a membership bit), so
    // filtering is done with a predicate that only skips this car's chassis.
    this.controller.updateVehicle(
      dt,
      undefined,
      undefined,
      (collider) => collider.parent()?.handle !== this.body.handle,
    );

    this.updateDrivetrain(dt, forwardSpeed, speedKmh);
  }

  private updateDrivetrain(dt: number, forwardSpeed: number, speedKmh: number): void {
    const p = this.car.physics;
    const throttle = this.controls.throttle;
    let targetRpm = this.car.idleRpm;

    if (forwardSpeed < -0.6) {
      this.gear = 'R';
      targetRpm = this.car.idleRpm + Math.min(1, speedKmh / 40) * (this.car.redlineRpm * 0.45);
    } else if (speedKmh < 1.5) {
      this.gear = 'N';
      targetRpm = this.car.idleRpm + throttle * 1600;
    } else {
      const ratio = Math.min(1, speedKmh / p.maxSpeedKmh);
      const gear = clamp(Math.floor(ratio * this.car.gearCount) + 1, 1, this.car.gearCount);
      if (gear !== this.lastGear) {
        if (this.lastGear !== 0 && gear > this.lastGear) gameEvents.emit('ui:sound', { kind: 'click' });
        this.lastGear = gear;
        this.onShift?.();
      }
      this.gear = String(gear);
      const bandStart = (gear - 1) / this.car.gearCount;
      const bandEnd = gear / this.car.gearCount;
      const frac = clamp((ratio - bandStart) / Math.max(0.001, bandEnd - bandStart), 0, 1);
      targetRpm =
        this.car.idleRpm + frac * (this.car.redlineRpm - this.car.idleRpm) * 0.94 + throttle * 350;
    }

    this.rpm = damp(this.rpm, Math.min(this.car.redlineRpm, targetRpm), 7, dt);
  }

  onShift?: () => void;

  /** Runs after physicsWorld.step(): reads telemetry and detects impacts. */
  postStep(dt: number): void {
    const forwardSpeed = this.controller.currentVehicleSpeed();
    this.forwardSpeed = forwardSpeed;
    this.speedKmh = Math.abs(forwardSpeed) * 3.6;

    const rotation = this.body.rotation();
    this.tempQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    const velocity = this.body.linvel();
    this.tempVelocity.set(velocity.x, velocity.y, velocity.z);
    this.tempForward.copy(FORWARD).applyQuaternion(this.tempQuat);
    this.tempRight.copy(RIGHT).applyQuaternion(this.tempQuat);

    const lateral = this.tempVelocity.dot(this.tempRight);
    const longitudinal = Math.max(2, Math.abs(this.tempVelocity.dot(this.tempForward)));
    this.drift = clamp(Math.abs(lateral) / (longitudinal * 0.55), 0, 1);
    this.slip = clamp(
      Math.abs(lateral) / Math.max(5, Math.abs(forwardSpeed)) +
        (this.controls.handbrake ? 0.35 : 0) +
        (this.controls.throttle > 0.9 && Math.abs(forwardSpeed) < 14 ? 0.25 : 0),
      0,
      1,
    );

    let contacts = 0;
    for (let i = 0; i < 4; i++) {
      if (this.controller.wheelIsInContact(i)) contacts++;
    }
    this.groundedWheels = contacts;
    this.airborne = contacts === 0;

    const speedDelta = Math.abs(this.previousSpeed - Math.abs(forwardSpeed));
    this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    if (speedDelta > 3.2 && this.collisionCooldown <= 0) {
      this.collisionCooldown = 0.35;
      if (this.isPlayer) {
        gameEvents.emit('vehicle:collision', { intensity: clamp(speedDelta / 18, 0.15, 1) });
      }
    }
    this.previousSpeed = Math.abs(forwardSpeed);
  }

  /** Syncs the visual model to the rigid body and animates wheels/lights. */
  updateVisual(dt: number): void {
    const p = this.car.physics;
    const t = this.body.translation();
    const r = this.body.rotation();

    this.visual.root.position.set(t.x, t.y, t.z);
    this.visual.root.quaternion.set(r.x, r.y, r.z, r.w);

    // Body roll/pitch is purely cosmetic and does not affect physics.
    const rollTarget = clamp(-this.steerAngle * Math.min(this.speedKmh, 220) * 0.0011, -0.075, 0.075);
    this.visual.bodyGroup.rotation.z = damp(this.visual.bodyGroup.rotation.z, rollTarget, 6, dt);
    const pitchTarget = clamp(
      (this.braking ? 1 : 0) * 0.012 - this.controls.throttle * 0.008,
      -0.03,
      0.03,
    );
    this.visual.bodyGroup.rotation.x = damp(this.visual.bodyGroup.rotation.x, pitchTarget, 6, dt);

    for (let i = 0; i < 4; i++) {
      const wheel = this.visual.wheels[i];
      const suspensionLength = this.controller.wheelSuspensionLength(i) ?? p.suspensionRest;
      wheel.pivot.position.set(wheel.x, p.connectionY - suspensionLength, wheel.z);
      // Mirror the physics steering sign (STEER_SIGN) so the wheel models
      // turn the same way the car steers: A = left, D = right.
      wheel.pivot.rotation.y = wheel.front ? -this.steerAngle : 0;
      const spin = this.controller.wheelRotation(i) ?? 0;
      wheel.spinner.rotation.x = spin;
    }

    this.visual.brakeMaterial.emissiveIntensity = this.braking ? 2.6 : 0.55;
    this.visual.headlightMaterial.emissiveIntensity = 1.7;
  }

  applyControls(controls: DriveControls): void {
    this.controls = controls;
  }

  addImpulse(x: number, y: number, z: number): void {
    this.body.applyImpulse({ x, y, z }, true);
  }

  dispose(): void {
    this.modelGeneration += 1;
    this.removeHeadlights();
    this.controller.free();
    this.scene.remove(this.visual.root);
    this.visual.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
      }
    });
    this.physics.world.removeRigidBody(this.body);
  }
}

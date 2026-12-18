import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { CarConfig } from './CarConfig';

export interface WheelVisual {
  pivot: THREE.Group;
  spinner: THREE.Group;
  radius: number;
  width: number;
  x: number;
  z: number;
  front: boolean;
}

export interface CarVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: WheelVisual[];
  brakeMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  bodyMaterials: THREE.MeshStandardMaterial[];
  wheelSpin: number[];
}

function standard(
  color: number,
  metalness = 0.3,
  roughness = 0.45,
  emissive = 0x000000,
  emissiveIntensity = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    emissive,
    emissiveIntensity,
  });
}

function addBox(
  parent: THREE.Object3D,
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addRounded(
  parent: THREE.Object3D,
  width: number,
  height: number,
  depth: number,
  radius: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const geometry = new RoundedBoxGeometry(width, height, depth, 3, Math.min(radius, height / 2.1));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildWheel(
  radius: number,
  width: number,
  accent: number,
): { spinner: THREE.Group; brakeMaterial: THREE.Material } {
  const spinner = new THREE.Group();

  const tyreMaterial = standard(0x101114, 0.05, 0.92);
  const rimMaterial = standard(0x9aa1ab, 0.85, 0.28);
  const discMaterial = standard(0x4a4e55, 0.6, 0.55);

  const tyreGeometry = new THREE.CylinderGeometry(radius, radius, width, 22, 1).rotateZ(
    Math.PI / 2,
  );
  const tyre = new THREE.Mesh(tyreGeometry, tyreMaterial);
  tyre.castShadow = true;
  spinner.add(tyre);

  const rimGeometry = new THREE.CylinderGeometry(radius * 0.63, radius * 0.63, width * 1.02, 14).rotateZ(
    Math.PI / 2,
  );
  const rim = new THREE.Mesh(rimGeometry, rimMaterial);
  spinner.add(rim);

  const discGeometry = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width * 0.6, 16).rotateZ(
    Math.PI / 2,
  );
  const disc = new THREE.Mesh(discGeometry, discMaterial);
  spinner.add(disc);

  const hubGeometry = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, width * 1.08, 10).rotateZ(
    Math.PI / 2,
  );
  const hub = new THREE.Mesh(hubGeometry, standard(0x24272c, 0.8, 0.35));
  spinner.add(hub);

  // Simple five-spoke suggestion.
  const spokeMaterial = standard(0xc7ccd4, 0.9, 0.25);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.72, radius * 0.1, radius * 1.05),
      spokeMaterial,
    );
    spoke.rotation.x = angle;
    spinner.add(spoke);
  }

  return { spinner, brakeMaterial: standard(accent, 0.5, 0.4) };
}

function addWheels(
  root: THREE.Group,
  car: CarConfig,
  wheelPivots: WheelVisual[],
  accent: number,
): void {
  const p = car.physics;
  const positions: Array<[number, number, boolean]> = [
    [-p.trackX, p.wheelBaseZ, true],
    [p.trackX, p.wheelBaseZ, true],
    [-p.trackX, -p.wheelBaseZ, false],
    [p.trackX, -p.wheelBaseZ, false],
  ];

  positions.forEach(([x, z, front], index) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, p.connectionY, z);
    const { spinner } = buildWheel(p.wheelRadius, p.wheelWidth, accent);
    pivot.add(spinner);

    // Brake caliper (does not spin).
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(p.wheelWidth * 0.55, p.wheelRadius * 0.55, p.wheelRadius * 0.22),
      standard(accent, 0.6, 0.35),
    );
    caliper.position.set(0, p.wheelRadius * 0.45, 0);
    pivot.add(caliper);

    root.add(pivot);
    wheelPivots.push({
      pivot,
      spinner,
      radius: p.wheelRadius,
      width: p.wheelWidth,
      x,
      z,
      front,
    });
    wheelPivots[index].pivot.rotation.order = 'YXZ';
  });
}

function buildCoupe(
  body: THREE.Group,
  car: CarConfig,
  paint: THREE.Material,
  accent: THREE.Material,
  glass: THREE.Material,
  trim: THREE.Material,
  light: THREE.MeshStandardMaterial,
  brake: THREE.MeshStandardMaterial,
): void {
  const p = car.physics;
  const width = p.chassisHalf.x * 2 + 0.05;
  const length = p.chassisHalf.z * 2 + 0.1;

  addRounded(body, width, 0.5, length, 0.22, paint, 0, 0.04, 0);
  addRounded(body, width * 0.78, 0.44, length * 0.5, 0.16, glass, 0, 0.4, -0.18);
  addBox(body, width * 0.7, 0.06, length * 0.32, paint, 0, 0.62, -0.22);
  addBox(body, width * 0.94, 0.22, 0.4, trim, 0, -0.09, length / 2 - 0.12);
  addBox(body, width * 0.94, 0.22, 0.36, trim, 0, -0.09, -length / 2 + 0.1);
  addBox(body, width * 0.98, 0.06, 0.5, trim, 0, -0.28, length / 2 - 0.2);
  addBox(body, width * 0.9, 0.1, 0.4, trim, 0, -0.27, -length / 2 + 0.2);
  addBox(body, 0.1, 0.12, length * 0.7, trim, width / 2 - 0.02, -0.24, 0);
  addBox(body, 0.1, 0.12, length * 0.7, trim, -width / 2 + 0.02, -0.24, 0);
  addBox(body, 0.36, 0.1, 0.06, light, width * 0.3, 0.12, length / 2 - 0.02);
  addBox(body, 0.36, 0.1, 0.06, light, -width * 0.3, 0.12, length / 2 - 0.02);
  addBox(body, width * 0.74, 0.08, 0.05, brake, 0, 0.2, -length / 2 + 0.01);
  addBox(body, 0.16, 0.08, 0.14, trim, width * 0.52, 0.32, 0.45);
  addBox(body, 0.16, 0.08, 0.14, trim, -width * 0.52, 0.32, 0.45);
  addBox(body, 0.34, 0.02, 1.5, accent, 0, 0.295, 0.85);
  addBox(body, 0.3, 0.02, 1.0, accent, 0, 0.655, -0.2);
  addBox(body, width * 0.82, 0.05, 0.32, paint, 0, 0.34, -length / 2 + 0.28);
  addBox(body, 0.05, 0.16, 0.2, trim, width * 0.34, 0.28, -length / 2 + 0.34);
  addBox(body, 0.05, 0.16, 0.2, trim, -width * 0.34, 0.28, -length / 2 + 0.34);
}

function buildSuper(
  body: THREE.Group,
  car: CarConfig,
  paint: THREE.Material,
  accent: THREE.Material,
  glass: THREE.Material,
  trim: THREE.Material,
  light: THREE.MeshStandardMaterial,
  brake: THREE.MeshStandardMaterial,
): void {
  const p = car.physics;
  const width = p.chassisHalf.x * 2 + 0.06;
  const length = p.chassisHalf.z * 2 + 0.1;

  addRounded(body, width, 0.42, length, 0.24, paint, 0, 0.0, 0);
  addRounded(body, width * 0.72, 0.4, length * 0.44, 0.18, glass, 0, 0.34, -0.15);
  addBox(body, width * 0.64, 0.06, length * 0.3, paint, 0, 0.55, -0.2);
  // Low, wide nose.
  addRounded(body, width * 0.92, 0.2, 1.1, 0.1, paint, 0, -0.12, length / 2 - 0.5);
  addBox(body, width * 1.03, 0.05, 0.55, trim, 0, -0.29, length / 2 - 0.18);
  addBox(body, width * 0.98, 0.08, 0.26, accent, 0, -0.25, length / 2 - 0.02);
  addBox(body, width * 0.92, 0.24, 0.4, trim, 0, -0.08, -length / 2 + 0.16);
  addBox(body, width * 0.7, 0.1, 0.04, brake, 0, 0.14, -length / 2 + 0.01);
  // Side intakes.
  addBox(body, 0.16, 0.16, 1.3, trim, width * 0.46, 0.08, -0.35);
  addBox(body, 0.16, 0.16, 1.3, trim, -width * 0.46, 0.08, -0.35);
  // Headlights.
  addBox(body, 0.42, 0.08, 0.08, light, width * 0.32, 0.02, length / 2 - 0.04);
  addBox(body, 0.42, 0.08, 0.08, light, -width * 0.32, 0.02, length / 2 - 0.04);
  addBox(body, 0.13, 0.09, 0.2, trim, width * 0.54, 0.28, 0.55);
  addBox(body, 0.13, 0.09, 0.2, trim, -width * 0.54, 0.28, 0.55);
  // Roof scoop + centre stripe.
  addBox(body, 0.24, 0.09, 0.8, accent, 0, 0.58, -0.55);
  addBox(body, 0.28, 0.02, 1.8, accent, 0, 0.225, 1.2);
  // Rear wing.
  addBox(body, width * 0.82, 0.045, 0.34, trim, 0, 0.4, -length / 2 + 0.2);
  addBox(body, 0.05, 0.22, 0.25, trim, width * 0.36, 0.28, -length / 2 + 0.22);
  addBox(body, 0.05, 0.22, 0.25, trim, -width * 0.36, 0.28, -length / 2 + 0.22);
}

function buildGT(
  body: THREE.Group,
  car: CarConfig,
  paint: THREE.Material,
  accent: THREE.Material,
  glass: THREE.Material,
  trim: THREE.Material,
  light: THREE.MeshStandardMaterial,
  brake: THREE.MeshStandardMaterial,
): void {
  const p = car.physics;
  const width = p.chassisHalf.x * 2 + 0.12;
  const length = p.chassisHalf.z * 2 + 0.08;

  addRounded(body, width, 0.46, length, 0.18, paint, 0, 0.02, 0);
  addRounded(body, width * 0.76, 0.4, length * 0.46, 0.14, glass, 0, 0.37, -0.2);
  addBox(body, width * 0.68, 0.05, length * 0.3, paint, 0, 0.57, -0.24);
  // Wide fenders.
  addRounded(body, 0.34, 0.22, 1.05, 0.1, paint, width * 0.46, -0.02, p.wheelBaseZ, );
  addRounded(body, 0.34, 0.22, 1.05, 0.1, paint, -width * 0.46, -0.02, p.wheelBaseZ);
  addRounded(body, 0.38, 0.26, 1.15, 0.1, paint, width * 0.48, 0.0, -p.wheelBaseZ);
  addRounded(body, 0.38, 0.26, 1.15, 0.1, paint, -width * 0.48, 0.0, -p.wheelBaseZ);
  // Splitter + diffuser.
  addBox(body, width * 1.02, 0.05, 0.7, trim, 0, -0.3, length / 2 - 0.22);
  addBox(body, width * 0.98, 0.1, 0.5, trim, 0, -0.28, -length / 2 + 0.2);
  // Livery + number boards.
  addBox(body, 0.46, 0.02, length * 0.92, accent, 0, 0.26, 0);
  addBox(body, 0.5, 0.24, 0.03, accent, 0, 0.44, -length / 2 + 0.02);
  addBox(body, 0.36, 0.1, 0.06, light, width * 0.3, 0.12, length / 2 - 0.01);
  addBox(body, 0.36, 0.1, 0.06, light, -width * 0.3, 0.12, length / 2 - 0.01);
  addBox(body, width * 0.72, 0.08, 0.05, brake, 0, 0.18, -length / 2 + 0.01);
  // Big rear wing.
  addBox(body, width * 0.95, 0.05, 0.42, trim, 0, 0.64, -length / 2 + 0.12);
  addBox(body, 0.05, 0.32, 0.3, trim, width * 0.42, 0.48, -length / 2 + 0.14);
  addBox(body, 0.05, 0.32, 0.3, trim, -width * 0.42, 0.48, -length / 2 + 0.14);
  addBox(body, width * 0.94, 0.025, 0.4, accent, 0, 0.67, -length / 2 + 0.12);
  addBox(body, 0.14, 0.08, 0.18, trim, width * 0.55, 0.3, 0.45);
  addBox(body, 0.14, 0.08, 0.18, trim, -width * 0.55, 0.3, 0.45);
}

function buildFormula(
  body: THREE.Group,
  car: CarConfig,
  paint: THREE.Material,
  accent: THREE.Material,
  glass: THREE.Material,
  trim: THREE.Material,
  light: THREE.MeshStandardMaterial,
  brake: THREE.MeshStandardMaterial,
): void {
  const p = car.physics;
  const width = p.chassisHalf.x * 2;
  const cz = p.chassisHalf.z;

  // ---- Monocoque / chassis tub (black) ----
  addRounded(body, width * 0.62, 0.28, 2.4, 0.08, paint, 0, 0.02, 0.0);

  // ---- Nose cone (long, sharp, black) ----
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.4, 8), paint);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.04, cz + 0.55);
  nose.castShadow = true;
  body.add(nose);
  // Nose splitter stripe (gold)
  addBox(body, 0.14, 0.02, 1.2, accent, 0, 0.22, cz + 0.35);

  // ---- Front wing (gold planes, black endplates) ----
  // Main plane — gold
  addBox(body, 2.0, 0.04, 0.5, accent, 0, -0.2, cz + 0.55);
  // Upper flap — black
  addBox(body, 1.75, 0.03, 0.42, paint, 0, -0.16, cz + 0.72);
  // Endplates — black
  addBox(body, 0.05, 0.16, 0.48, paint, 1.04, -0.1, cz + 0.55);
  addBox(body, 0.05, 0.16, 0.48, paint, -1.04, -0.1, cz + 0.55);
  // Lower strakes — gold
  addBox(body, 1.9, 0.02, 0.1, accent, 0, -0.25, cz + 0.82);

  // ---- Side pods (black) with gold radiator intakes ----
  addRounded(body, 0.36, 0.26, 1.0, 0.08, paint, width * 0.76, 0.0, -0.45);
  addRounded(body, 0.36, 0.26, 1.0, 0.08, paint, -width * 0.76, 0.0, -0.45);
  // Radiator intakes — gold
  addBox(body, 0.24, 0.12, 0.45, accent, width * 0.82, 0.1, -0.3);
  addBox(body, 0.24, 0.12, 0.45, accent, -width * 0.82, 0.1, -0.3);
  // Sidepod strakes — gold
  addBox(body, 0.04, 0.04, 0.6, accent, width * 0.78, 0.17, -0.45);
  addBox(body, 0.04, 0.04, 0.6, accent, -width * 0.78, 0.17, -0.45);

  // ---- Cockpit + seat + halo (black/trim) ----
  // Seat insert — trim (dark)
  addRounded(body, width * 0.38, 0.12, 0.5, 0.06, trim, 0, 0.16, 0.1);
  // Small windscreen — glass
  addBox(body, width * 0.42, 0.05, 0.1, glass, 0, 0.28, 0.42);
  // Halo — trim
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.04, 6, 12, Math.PI), trim);
  halo.rotation.x = Math.PI / 2;
  halo.rotation.z = Math.PI;
  halo.position.set(0, 0.46, 0.22);
  halo.castShadow = true;
  body.add(halo);
  // Halo mounts — trim
  addBox(body, 0.04, 0.14, 0.05, trim, width * 0.3, 0.26, 0.14);
  addBox(body, 0.04, 0.14, 0.05, trim, -width * 0.3, 0.26, 0.14);
  // Roll hoop behind cockpit — trim
  addBox(body, 0.06, 0.26, 0.08, trim, 0, 0.4, cz - 0.45);

  // ---- Engine cover / airbox (black) ----
  addRounded(body, width * 0.48, 0.32, 1.1, 0.12, paint, 0, 0.16, -1.05);
  // Engine air intake — gold
  addBox(body, 0.28, 0.05, 0.45, accent, 0, 0.46, -0.75);

  // ---- Rear wing (gold planes, black endplates) ----
  // Main plane — gold
  addBox(body, 1.8, 0.05, 0.45, accent, 0, 0.52, -cz + 0.1);
  // Upper flap — black
  addBox(body, 1.6, 0.04, 0.38, paint, 0, 0.57, -cz + 0.28);
  // Endplates — black
  addBox(body, 0.05, 0.42, 0.5, paint, 0.92, 0.52, -cz + 0.15);
  addBox(body, 0.05, 0.42, 0.5, paint, -0.92, 0.52, -cz + 0.15);
  // Endplate supports — trim
  addBox(body, 0.04, 0.28, 0.08, trim, 0.89, 0.66, -cz + 0.1);
  addBox(body, 0.04, 0.28, 0.08, trim, -0.89, 0.66, -cz + 0.1);
  // Lower wing element — gold
  addBox(body, 1.7, 0.02, 0.36, accent, 0, 0.49, -cz + 0.42);

  // ---- Rear diffuser (gold) ----
  addBox(body, 1.4, 0.05, 0.6, accent, 0, -0.12, -cz + 0.5);
  addBox(body, 1.3, 0.03, 0.5, paint, 0, -0.15, -cz + 0.65);

  // ---- Lights + rain light ----
  addBox(body, 0.14, 0.06, 0.05, light, 0.22, 0.015, cz - 0.12);
  addBox(body, 0.14, 0.06, 0.05, light, -0.22, 0.015, cz - 0.12);
  addBox(body, 0.16, 0.08, 0.04, brake, 0, 0.14, -cz + 0.3);
}

export function createCarVisual(
  car: CarConfig,
  paintColor: number,
  accentColor: number,
): CarVisual {
  const root = new THREE.Group();
  root.name = `car-${car.id}`;
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paint = standard(paintColor, 0.45, 0.3);
  paint.envMapIntensity = 1.2;
  const accent = standard(accentColor, 0.35, 0.4);
  const glass = standard(0x0a0f15, 0.4, 0.12);
  glass.transparent = true;
  glass.opacity = 0.94;
  const trim = standard(0x0b0c0f, 0.35, 0.7);
  const light = standard(0xfff2cf, 0.1, 0.25, 0xffe5b0, 1.8);
  const brake = standard(0x6b0c0c, 0.1, 0.3, 0xff1a1a, 0.6);

  const builder =
    car.style === 'formula'
      ? buildFormula
      : car.style === 'gt'
        ? buildGT
        : car.style === 'super'
          ? buildSuper
          : buildCoupe;

  builder(bodyGroup, car, paint, accent, glass, trim, light, brake);

  const wheels: WheelVisual[] = [];
  addWheels(root, car, wheels, accentColor);

  return {
    root,
    bodyGroup,
    wheels,
    brakeMaterial: brake,
    headlightMaterial: light,
    bodyMaterials: [paint, accent, glass, trim],
    wheelSpin: [0, 0, 0, 0],
  };
}

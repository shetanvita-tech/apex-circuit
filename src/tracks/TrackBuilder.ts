import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CHECKPOINT_COUNT,
  COLLISION_GROUPS,
  interactionGroups,
  type GraphicsSettings,
} from '../config/GameConfig';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { mulberry32 } from '../utils/MathUtils';
import { Track, type TrackSample } from './Track';
import { createTrackCurve, type TrackConfig } from './TrackConfig';

const UP = new THREE.Vector3(0, 1, 0);

function asphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8b8d92';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const shade = 90 + Math.floor(Math.random() * 90);
      ctx.fillStyle = `rgba(${shade},${shade},${shade + 4},${0.12 + Math.random() * 0.2})`;
      const size = Math.random() * 2.2 + 0.4;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, size, size);
    }
    // Subtle tarmac seams.
    ctx.strokeStyle = 'rgba(40,42,46,0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const y = Math.random() * 256;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y + (Math.random() - 0.5) * 8);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function checkerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const rows = 2;
    const cw = canvas.width / cols;
    const ch = canvas.height / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f2ea' : '#101114';
        ctx.fillRect(x * cw, y * ch, cw, ch);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function signTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 192);
    gradient.addColorStop(0, '#101218');
    gradient.addColorStop(1, '#05060a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1024, 192);
    ctx.strokeStyle = '#d8b25a';
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, 1012, 180);
    ctx.fillStyle = '#f3d98b';
    ctx.font = '700 92px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 512, 82);
    ctx.fillStyle = '#c9cdd6';
    ctx.font = '500 34px "Segoe UI", Arial, sans-serif';
    ctx.fillText(subtitle, 512, 150);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildRibbon(
  samples: TrackSample[],
  width: number,
  yOffset: number,
  totalLength: number,
  uvScale = 6,
): { geometry: THREE.BufferGeometry; positions: Float32Array; indices: Uint32Array } {
  const count = samples.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = new Uint32Array(count * 6);

  let distance = 0;
  for (let i = 0; i < count; i++) {
    const sample = samples[i];
    if (i > 0) distance += samples[i - 1].position.distanceTo(sample.position);
    const half = width / 2;
    const left = sample.position.clone().addScaledVector(sample.right, -half);
    const right = sample.position.clone().addScaledVector(sample.right, half);
    left.y += yOffset;
    right.y += yOffset;

    const base = i * 6;
    positions[base] = left.x;
    positions[base + 1] = left.y;
    positions[base + 2] = left.z;
    positions[base + 3] = right.x;
    positions[base + 4] = right.y;
    positions[base + 5] = right.z;

    const uvBase = i * 4;
    uvs[uvBase] = 0;
    uvs[uvBase + 1] = distance / uvScale;
    uvs[uvBase + 2] = 1;
    uvs[uvBase + 3] = distance / uvScale;
  }

  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const a = i * 2;
    const b = i * 2 + 1;
    const c = next * 2;
    const d = next * 2 + 1;
    const base = i * 6;
    indices[base] = a;
    indices[base + 1] = c;
    indices[base + 2] = b;
    indices[base + 3] = b;
    indices[base + 4] = c;
    indices[base + 5] = d;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  void totalLength;
  return { geometry, positions, indices };
}

function buildStartGantry(
  track: TrackConfig,
  position: THREE.Vector3,
  yaw: number,
  width: number,
): THREE.Group {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = yaw;

  const metal = new THREE.MeshStandardMaterial({ color: 0x3b3f46, metalness: 0.6, roughness: 0.4 });
  const beamMaterial = new THREE.MeshStandardMaterial({
    color: 0x15171c,
    metalness: 0.35,
    roughness: 0.55,
  });

  const postGeometry = new THREE.BoxGeometry(0.65, 7.2, 0.65);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeometry, metal);
    post.position.set(side * (width / 2 + 2.2), 3.6, 0);
    post.castShadow = true;
    group.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(width + 5.2, 1.15, 1), beamMaterial);
  beam.position.set(0, 7.1, 0);
  beam.castShadow = true;
  group.add(beam);

  const texture = signTexture('APEX CIRCUIT', track.name.toUpperCase());
  const signMaterial = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width + 1.5, 1.85), signMaterial);
  sign.position.set(0, 6.35, 0.55);
  group.add(sign);
  const back = sign.clone();
  back.rotation.y = Math.PI;
  back.position.z = -0.55;
  group.add(back);

  const lightGeometry = new THREE.SphereGeometry(0.22, 10, 8);
  const offLight = new THREE.MeshStandardMaterial({
    color: 0x3a0d0d,
    emissive: 0x6b0b0b,
    emissiveIntensity: 0.5,
  });
  for (let i = 0; i < 5; i++) {
    const lamp = new THREE.Mesh(lightGeometry, offLight);
    lamp.position.set((i - 2) * 1.05, 7.1, 0.56);
    group.add(lamp);
  }
  return group;
}

function buildGrandstand(
  width: number,
  rows: number,
  seatColor: number,
): THREE.Group {
  const group = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8f949b, roughness: 0.8 });
  const seats = new THREE.MeshStandardMaterial({ color: seatColor, roughness: 0.65, metalness: 0.1 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 0.35, roughness: 0.45 });

  const depth = rows * 1.35;
  const base = new THREE.Mesh(new THREE.BoxGeometry(width, 1.1, depth + 1), concrete);
  base.position.set(0, 0.55, 0);
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  for (let row = 0; row < rows; row++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(width, 0.6, 1.2), seats);
    step.position.set(0, 1.25 + row * 0.55, -depth / 2 + row * 1.15 + 1.4);
    step.castShadow = true;
    step.receiveShadow = true;
    group.add(step);
  }

  const roofHeight = 3.4 + rows * 0.55;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 1.4, 0.2, depth + 3.2), roofMaterial);
  roof.position.set(0, roofHeight, 0.4);
  roof.castShadow = true;
  group.add(roof);

  const postGeometry = new THREE.BoxGeometry(0.22, roofHeight, 0.22);
  for (const x of [-width / 2, 0, width / 2]) {
    for (const z of [-depth / 2, depth / 2]) {
      const post = new THREE.Mesh(postGeometry, concrete);
      post.position.set(x, roofHeight / 2, z);
      post.castShadow = true;
      group.add(post);
    }
  }
  return group;
}

function buildPitBuilding(): THREE.Group {
  const group = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ color: 0xd7d9dc, roughness: 0.65 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x1a2a38,
    metalness: 0.55,
    roughness: 0.18,
    emissive: 0x0c1a24,
    emissiveIntensity: 0.4,
  });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.4 });

  const shell = new THREE.Mesh(new THREE.BoxGeometry(92, 9, 16), wall);
  shell.position.y = 4.5;
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  const windows = new THREE.Mesh(new THREE.BoxGeometry(88, 2, 0.4), glass);
  windows.position.set(0, 5.6, 8.1);
  group.add(windows);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(96, 0.5, 19), trim);
  roof.position.y = 9.2;
  roof.castShadow = true;
  group.add(roof);

  for (let i = 0; i < 10; i++) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(6, 3.4, 0.3), trim);
    door.position.set(-40 + i * 8.9, 1.7, 8.15);
    group.add(door);
  }
  return group;
}

function addScenery(
  group: THREE.Group,
  samples: TrackSample[],
  config: TrackConfig,
  settings: GraphicsSettings,
): void {
  const maxTrees = Math.min(260, settings.treeCount + 20);
  if (config.theme.tree !== 'none') {
    const rand = mulberry32(config.id.length * 7919 + 1337);
    const count = maxTrees;
    const trunkGeometry = new THREE.CylinderGeometry(0.18, 0.26, 3.2, 6);
    trunkGeometry.translate(0, 1.6, 0);

    let foliageGeometry: THREE.BufferGeometry;
    if (config.theme.tree === 'palm') {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 7; i++) {
        const frond = new THREE.ConeGeometry(0.5, 2.8, 5);
        frond.rotateX(1.15);
        frond.rotateY((i / 7) * Math.PI * 2);
        frond.translate(0, 5.1, 0);
        parts.push(frond);
      }
      foliageGeometry = mergeGeometries(parts) ?? new THREE.ConeGeometry(1.4, 2.2, 6);
    } else {
      const lower = new THREE.ConeGeometry(1.75, 4.4, 7);
      lower.translate(0, 3.6, 0);
      const middle = new THREE.ConeGeometry(1.35, 3.4, 7);
      middle.translate(0, 5.4, 0);
      const upper = new THREE.ConeGeometry(0.9, 2.4, 7);
      upper.translate(0, 6.9, 0);
      foliageGeometry = mergeGeometries([lower, middle, upper]) ?? lower;
    }

    const trunkMaterial = new THREE.MeshStandardMaterial({
      color: config.theme.tree === 'palm' ? 0x7a6146 : 0x4a3524,
      roughness: 0.95,
    });
    const foliageMaterial = new THREE.MeshStandardMaterial({
      color: config.theme.tree === 'palm' ? 0x3f7a3a : 0x2f5130,
      roughness: 0.9,
    });

    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, count);
    const foliage = new THREE.InstancedMesh(foliageGeometry, foliageMaterial, count);
    trunks.castShadow = true;
    foliage.castShadow = true;
    trunks.receiveShadow = true;
    foliage.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const halfWidth = config.width / 2;
    // Keep every tree well clear of the tarmac: at least 18 m past the road edge,
    // and never within clearance of any centreline sample. Hairpins loop the
    // track back close to itself, so "outside" one section can be "on" another.
    const minClearanceSq = (halfWidth + 18) * (halfWidth + 18);
    const target = Math.min(settings.treeCount, count);
    let placed = 0;
    const maxAttempts = target * 10 + 60;
    for (let attempt = 0; attempt < maxAttempts && placed < target; attempt++) {
      const t = rand();
      const sampleIndex = Math.floor(t * samples.length) % samples.length;
      const sample = samples[sampleIndex];
      const side = rand() < 0.5 ? -1 : 1;
      const offset = halfWidth + 18 + rand() * 40;
      const pos = sample.position
        .clone()
        .addScaledVector(sample.right, side * offset);
      pos.y += -0.1;

      let tooClose = false;
      for (const s of samples) {
        const dx = pos.x - s.position.x;
        const dz = pos.z - s.position.z;
        if (dx * dx + dz * dz < minClearanceSq) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const scale = 0.75 + rand() * 0.75;
      dummy.position.copy(pos);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);
      foliage.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    trunks.instanceMatrix.needsUpdate = true;
    foliage.instanceMatrix.needsUpdate = true;
    trunks.count = placed;
    foliage.count = placed;
    trunks.name = 'trees-trunks';
    foliage.name = 'trees-foliage';
    group.add(trunks, foliage);
  }

  // Rocks / boulders.
  if (config.theme.tree !== 'none') {
    const rand = mulberry32(4242);
    const rockGeometry = new THREE.DodecahedronGeometry(1.4, 0);
    const rockMaterial = new THREE.MeshStandardMaterial({ color: 0x6d6a63, roughness: 0.95 });
    const rocks = new THREE.InstancedMesh(rockGeometry, rockMaterial, 40);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 40; i++) {
      const sample = samples[Math.floor(rand() * samples.length)];
      const side = rand() < 0.5 ? -1 : 1;
      const pos = sample.position
        .clone()
        .addScaledVector(sample.right, side * (config.width / 2 + 4 + rand() * 18));
      pos.y += rand() * 0.4;
      dummy.position.copy(pos);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      dummy.scale.set(0.6 + rand() * 1.4, 0.4 + rand() * 0.9, 0.6 + rand() * 1.4);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    rocks.count = Math.min(40, 10 + settings.treeCount / 6);
    group.add(rocks);
  }

  // Distant mountains for depth.
  if (config.id !== 'grand-prix') {
    const rand = mulberry32(9001);
    const mountainMaterial = new THREE.MeshStandardMaterial({
      color: config.id === 'forest' ? 0x435c46 : 0x9a8f7d,
      roughness: 1,
      flatShading: true,
    });
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2 + rand() * 0.4;
      const radius = 850 + rand() * 500;
      const height = 180 + rand() * 240;
      const mountain = new THREE.Mesh(
        new THREE.ConeGeometry(260 + rand() * 220, height, 5),
        mountainMaterial,
      );
      mountain.position.set(Math.cos(angle) * radius, height / 2 - 40, Math.sin(angle) * radius);
      mountain.rotation.y = rand() * Math.PI;
      group.add(mountain);
    }
  }
}

export function buildTrack(
  config: TrackConfig,
  physics: PhysicsWorld,
  settings: GraphicsSettings,
): Track {
  const curve = createTrackCurve(config);
  const length = curve.getLength();
  const count = Math.min(1400, Math.max(600, Math.round(length / 2.2)));
  const group = new THREE.Group();
  group.name = `track-${config.id}`;

  const samples: TrackSample[] = [];
  let distance = 0;
  let previousPosition = curve.getPointAt(0);
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const position = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(UP, tangent).normalize();
    if (i > 0) distance += previousPosition.distanceTo(position);
    samples.push({ position, tangent, right, curvature: 0, distance });
    previousPosition = position;
  }

  const spacing = length / count;
  for (let i = 0; i < count; i++) {
    const prev = samples[(i - 1 + count) % count].tangent;
    const next = samples[(i + 1) % count].tangent;
    const angle = Math.acos(THREE.MathUtils.clamp(prev.dot(next), -1, 1));
    samples[i].curvature = angle / (2 * spacing);
  }
  // Smooth curvature.
  for (let i = 0; i < count; i++) {
    samples[i].curvature =
      (samples[(i - 1 + count) % count].curvature +
        samples[i].curvature * 2 +
        samples[(i + 1) % count].curvature) /
      4;
  }

  const theme = config.theme;

  // ---- Road surface ----
  const road = buildRibbon(samples, config.width, 0, length, 7);
  const asphalt = asphaltTexture();
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: asphalt,
    color: theme.road,
    roughness: 0.93,
    metalness: 0.04,
  });
  const roadMesh = new THREE.Mesh(road.geometry, roadMaterial);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'road';
  group.add(roadMesh);

  // ---- Edge lines ----
  const lineMaterial = new THREE.MeshStandardMaterial({
    color: 0xf2f1e8,
    roughness: 0.55,
    emissive: 0x1a1a17,
    emissiveIntensity: 0.4,
  });
  for (const side of [-1, 1]) {
    const shy = 0.02;
    const positions = new Float32Array(count * 2 * 3);
    const indices = new Uint32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const sample = samples[i];
      const inner = sample.position
        .clone()
        .addScaledVector(sample.right, side * (config.width / 2 - 0.65));
      inner.y += shy;
      const outer = sample.position
        .clone()
        .addScaledVector(sample.right, side * (config.width / 2 - 0.4));
      outer.y += shy;
      const base = i * 6;
      positions[base] = inner.x;
      positions[base + 1] = inner.y;
      positions[base + 2] = inner.z;
      positions[base + 3] = outer.x;
      positions[base + 4] = outer.y;
      positions[base + 5] = outer.z;
    }
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      const a = i * 2;
      const b = i * 2 + 1;
      const c = next * 2;
      const d = next * 2 + 1;
      const base = i * 6;
      indices[base] = a;
      indices[base + 1] = c;
      indices[base + 2] = b;
      indices[base + 3] = b;
      indices[base + 4] = c;
      indices[base + 5] = d;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    group.add(new THREE.Mesh(geometry, lineMaterial));
  }

  // ---- Curbs on the corners ----
  const curbRed = new THREE.MeshStandardMaterial({ color: 0xb43b32, roughness: 0.7 });
  const curbWhite = new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.7 });
  const curbGeometry = new THREE.BoxGeometry(0.62, 0.09, spacing * 2.2);
  const curbInstances: Array<{ matrix: THREE.Matrix4 }> = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i += 2) {
    const sample = samples[i];
    if (sample.curvature < 0.017) continue;
    for (const side of [-1, 1]) {
      const pos = sample.position
        .clone()
        .addScaledVector(sample.right, side * (config.width / 2 + 0.1));
      pos.y += 0.045;
      dummy.position.copy(pos);
      dummy.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbInstances.push({ matrix: dummy.matrix.clone() });
    }
  }
  if (curbInstances.length > 0) {
    const redCount = Math.ceil(curbInstances.length / 2);
    const whiteCount = curbInstances.length - redCount;
    const redMesh = new THREE.InstancedMesh(curbGeometry, curbRed, redCount);
    const whiteMesh = new THREE.InstancedMesh(curbGeometry, curbWhite, whiteCount);
    let redIndex = 0;
    let whiteIndex = 0;
    curbInstances.forEach((item, index) => {
      if (index % 2 === 0) redMesh.setMatrixAt(redIndex++, item.matrix);
      else whiteMesh.setMatrixAt(whiteIndex++, item.matrix);
    });
    redMesh.instanceMatrix.needsUpdate = true;
    whiteMesh.instanceMatrix.needsUpdate = true;
    redMesh.receiveShadow = true;
    whiteMesh.receiveShadow = true;
    group.add(redMesh, whiteMesh);
  }

  // ---- Start line ----
  const start = samples[0];
  const startYaw = Math.atan2(start.tangent.x, start.tangent.z);
  const startGroup = new THREE.Group();
  startGroup.position.copy(start.position).setY(start.position.y + 0.025);
  startGroup.rotation.y = startYaw;
  const checker = checkerTexture();
  const startLine = new THREE.Mesh(
    new THREE.PlaneGeometry(config.width * 0.96, 2.6),
    new THREE.MeshStandardMaterial({ map: checker, roughness: 0.7 }),
  );
  startLine.rotation.x = -Math.PI / 2;
  startLine.receiveShadow = true;
  startGroup.add(startLine);
  group.add(startGroup);

  // ---- Barriers (visual + colliders) ----
  const barrierGeometry = new THREE.BoxGeometry(0.32, 1.05, spacing * 2.05);
  const barrierMaterial = new THREE.MeshStandardMaterial({
    color: config.id === 'grand-prix' ? 0xe4e2dc : 0xb9bec6,
    metalness: 0.35,
    roughness: 0.55,
  });
  const barrierTopMaterial = new THREE.MeshStandardMaterial({
    color: config.id === 'grand-prix' ? 0xb43b32 : theme.accent,
    metalness: 0.2,
    roughness: 0.6,
  });
  const barrierTopGeometry = new THREE.BoxGeometry(0.36, 0.14, spacing * 2.05);

  const barrierCount = Math.floor(count / 2) * 2;
  const barriers = new THREE.InstancedMesh(barrierGeometry, barrierMaterial, barrierCount);
  const barrierTops = new THREE.InstancedMesh(barrierTopGeometry, barrierTopMaterial, barrierCount);
  let barrierIndex = 0;
  for (let i = 0; i < count; i += 2) {
    for (const side of [-1, 1]) {
      const sample = samples[i];
      const pos = sample.position
        .clone()
        .addScaledVector(sample.right, side * (config.width / 2 + 1.15));
      pos.y += 0.55;
      dummy.position.copy(pos);
      dummy.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (barrierIndex < barrierCount) {
        barriers.setMatrixAt(barrierIndex, dummy.matrix);
        dummy.position.y += 0.58;
        dummy.updateMatrix();
        barrierTops.setMatrixAt(barrierIndex, dummy.matrix);
        barrierIndex++;
      }
    }
  }
  barriers.count = barrierIndex;
  barrierTops.count = barrierIndex;
  barriers.instanceMatrix.needsUpdate = true;
  barrierTops.instanceMatrix.needsUpdate = true;
  barriers.castShadow = true;
  barriers.receiveShadow = true;
  group.add(barriers, barrierTops);

  // ---- Static physics colliders ----
  const fixedBody = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const worldGroup = interactionGroups(COLLISION_GROUPS.WORLD, 0xffff);

  const roadDesc = RAPIER.ColliderDesc.trimesh(road.positions, road.indices)
    .setFriction(0.98)
    .setCollisionGroups(worldGroup);
  physics.world.createCollider(roadDesc, fixedBody);

  // Barrier colliders, batched every 4 samples.
  const barrierStep = 4;
  for (let i = 0; i < count; i += barrierStep) {
    const sampleA = samples[i];
    const sampleB = samples[(i + barrierStep) % count];
    const mid = sampleA.position.clone().add(sampleB.position).multiplyScalar(0.5);
    const tangent = sampleA.tangent.clone().add(sampleB.tangent).normalize();
    const yaw = Math.atan2(tangent.x, tangent.z);
    const quaternion = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const halfLength = sampleA.position.distanceTo(sampleB.position) / 2 + 0.35;
    for (const side of [-1, 1]) {
      const pos = mid
        .clone()
        .addScaledVector(sampleA.right, side * (config.width / 2 + 1.15));
      const desc = RAPIER.ColliderDesc.cuboid(0.35, 0.75, halfLength)
        .setTranslation(pos.x, pos.y + 0.75, pos.z)
        .setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w })
        .setFriction(0.35)
        .setRestitution(0.2)
        .setCollisionGroups(worldGroup);
      physics.world.createCollider(desc, fixedBody);
    }
  }

  // Invisible catch floor far below the circuit.
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(1600, 1, 1600)
      .setTranslation(0, -12, 0)
      .setCollisionGroups(worldGroup),
    fixedBody,
  );

  // Surrounding terrain ribbon (sand/verge). Renders the sandy/ground
  // colour around the circuit and now has a physics trimesh collider so
  // cars that run wide don't fall through the floor. Kept narrow so cars
  // don't get stuck in a wide sand field — just a modest verge beside the track.
  const terrain = buildRibbon(samples, config.width + 6, -0.18, length, 12);
  const terrainMaterial = new THREE.MeshStandardMaterial({
    color: theme.verge,
    roughness: 0.98,
    metalness: 0,
  });
  const terrainMesh = new THREE.Mesh(terrain.geometry, terrainMaterial);
  terrainMesh.receiveShadow = true;
  terrainMesh.name = 'terrain';
  group.add(terrainMesh);

  // Physics collider for the sand/verge surface. The road ribbon sits ~0.18 m
  // above this terrain, so wheel rays hitting tarmac take precedence; only
  // cars that run wide make contact with the sand collider, providing grip
  // loss instead of freefall.
  physics.world.createCollider(
    RAPIER.ColliderDesc.trimesh(terrain.positions, terrain.indices)
      .setFriction(0.55)
      .setCollisionGroups(worldGroup),
    fixedBody,
  );

  // Wide base plane far below, mostly hidden by fog.
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 3200),
    new THREE.MeshStandardMaterial({ color: theme.ground, roughness: 1 }),
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.8;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  if (theme.water) {
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshStandardMaterial({
        color: 0x1d5874,
        roughness: 0.16,
        metalness: 0.35,
      }),
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.y = -1.35;
    group.add(ocean);
  }

  // ---- Scenery ----
  addScenery(group, samples, config, settings);

  // Start gantry.
  group.add(buildStartGantry(config, start.position, startYaw, config.width));

  // Grandstands.
  const standPositions: Array<{ progress: number; side: number; width: number; rows: number }> = [
    { progress: 0.985, side: -1, width: 46, rows: 6 },
    { progress: 0.025, side: 1, width: 52, rows: 7 },
  ];
  if (config.id === 'grand-prix') {
    standPositions.push({ progress: 0.5, side: 1, width: 44, rows: 5 });
    standPositions.push({ progress: 0.75, side: -1, width: 38, rows: 4 });
  }
  standPositions.forEach((stand, index) => {
    const sample = samples[Math.floor(stand.progress * count) % count];
    const position = sample.position
      .clone()
      .addScaledVector(sample.right, stand.side * (config.width / 2 + 19));
    const grandstand = buildGrandstand(
      stand.width,
      stand.rows,
      index % 2 === 0 ? 0x2a3c5c : 0x5c2a2a,
    );
    grandstand.position.copy(position);
    grandstand.rotation.y = Math.atan2(sample.tangent.x, sample.tangent.z) + Math.PI / 2;
    group.add(grandstand);
  });

  // Pit building on the main straight.
  if (config.id === 'grand-prix') {
    const sample = samples[Math.floor(0.05 * count)];
    const pit = buildPitBuilding();
    pit.position
      .copy(sample.position)
      .addScaledVector(sample.right, config.width / 2 + 30);
    pit.rotation.y = Math.atan2(sample.tangent.x, sample.tangent.z);
    group.add(pit);

    // Grid box markings.
    const gridGeometry = new THREE.PlaneGeometry(2.4, 0.16);
    const gridMaterial = new THREE.MeshBasicMaterial({ color: 0xf0eee6 });
    for (let i = 0; i < 8; i++) {
      const progress = 0.012 + i * 0.004;
      const s = samples[Math.floor(progress * count) % count];
      for (const side of [-1, 1]) {
        const marking = new THREE.Mesh(gridGeometry, gridMaterial);
        marking.position
          .copy(s.position)
          .addScaledVector(s.right, side * 2.55);
        marking.position.y += 0.035;
        marking.rotation.x = -Math.PI / 2;
        marking.rotation.z = -Math.atan2(s.tangent.x, s.tangent.z);
        group.add(marking);
      }
    }
  }

  const checkpoints = Array.from(
    { length: CHECKPOINT_COUNT },
    (_, index) => index / CHECKPOINT_COUNT,
  );

  return new Track(config, curve, samples, group, physics, checkpoints);
}

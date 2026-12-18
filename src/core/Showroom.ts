import * as THREE from 'three';
import { createCarVisual, type CarVisual } from '../vehicles/CarFactory';
import { getCarById, rideHeight } from '../vehicles/CarConfig';
import type { GraphicsSettings } from '../config/GameConfig';
import { loadGLB, fitModelToChassis, disposeObject3D } from '../rendering/ModelLoader';

const PLATFORM_TOP = 0.07;

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * The rotating showroom used behind the menus and garage. Reuses the game
 * renderer/camera but owns its own lighting, floor and car model.
 */
export class Showroom {
  readonly group = new THREE.Group();
  private turntable = new THREE.Group();
  private carVisual: CarVisual | null = null;
  private carId = '';
  private modelGeneration = 0;
  private elapsed = 0;
  private dust: THREE.Points | null = null;
  private settings: GraphicsSettings;
  private tempForward = new THREE.Vector3();
  private tempRight = new THREE.Vector3();
  private shift = 1.35;

  constructor(scene: THREE.Scene, carId: string, settings: GraphicsSettings) {
    this.settings = settings;
    this.group.name = 'showroom';
    scene.add(this.group);

    this.buildRoom();
    this.setCar(carId);
  }

  private buildRoom(): void {
    // Dark reflective floor.
    const floorTexture = canvasTexture(512, (ctx) => {
      const gradient = ctx.createRadialGradient(256, 256, 20, 256, 256, 256);
      gradient.addColorStop(0, '#1b1e26');
      gradient.addColorStop(0.45, '#0d0f14');
      gradient.addColorStop(1, '#050609');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 512, 512);
    });
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(46, 64),
      new THREE.MeshStandardMaterial({
        map: floorTexture,
        color: 0xffffff,
        metalness: 0.72,
        roughness: 0.28,
        envMapIntensity: 1.15,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Turntable.
    const turntableBase = new THREE.Mesh(
      new THREE.CylinderGeometry(3.55, 3.7, PLATFORM_TOP, 64),
      new THREE.MeshStandardMaterial({
        color: 0x111319,
        metalness: 0.85,
        roughness: 0.24,
        envMapIntensity: 1.3,
      }),
    );
    turntableBase.position.y = PLATFORM_TOP / 2;
    turntableBase.receiveShadow = true;
    this.group.add(turntableBase);

    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xd8b25a, toneMapped: false });
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(3.68, 0.018, 8, 128), ringMaterial);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = PLATFORM_TOP + 0.004;
    this.group.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.012, 8, 96), ringMaterial);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = PLATFORM_TOP + 0.004;
    this.group.add(innerRing);

    const underglow = new THREE.Mesh(
      new THREE.CircleGeometry(2.3, 48),
      new THREE.MeshBasicMaterial({
        color: 0xd8b25a,
        transparent: true,
        opacity: 0.06,
        depthWrite: false,
      }),
    );
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.y = PLATFORM_TOP + 0.002;
    this.group.add(underglow);

    // Backdrop glow ring behind the car.
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 18),
      new THREE.MeshBasicMaterial({
        map: canvasTexture(512, (ctx) => {
          const gradient = ctx.createRadialGradient(256, 240, 10, 256, 240, 300);
          gradient.addColorStop(0, 'rgba(50,58,72,0.85)');
          gradient.addColorStop(0.45, 'rgba(18,21,28,0.7)');
          gradient.addColorStop(1, 'rgba(4,5,8,0)');
          ctx.fillStyle = gradient;
          ctx.fillRect(0, 0, 512, 512);
        }),
        transparent: true,
        depthWrite: false,
      }),
    );
    backdrop.position.set(0, 4.2, -13);
    this.group.add(backdrop);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(4.4, 0.022, 8, 140),
      new THREE.MeshBasicMaterial({
        color: 0x8d6f34,
        transparent: true,
        opacity: 0.55,
        toneMapped: false,
      }),
    );
    halo.position.set(0, 3.6, -12.8);
    this.group.add(halo);

    // Lighting: warm key, gold rim, cool fill.
    const hemi = new THREE.HemisphereLight(0x56627a, 0x07080b, 0.55);
    this.group.add(hemi);

    const key = new THREE.SpotLight(0xfff2dc, 1300, 42, 0.52, 0.55, 1.55);
    key.position.set(5.5, 8.5, 7.5);
    key.target.position.set(0, 0.6, 0);
    key.castShadow = this.settings.shadows;
    key.shadow.mapSize.set(this.settings.shadowMapSize, this.settings.shadowMapSize);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    this.group.add(key, key.target);

    const rim = new THREE.SpotLight(0xd9ad57, 1550, 38, 0.6, 0.6, 1.5);
    rim.position.set(-6.5, 5.5, -7.5);
    rim.target.position.set(0, 0.9, 0);
    rim.castShadow = false;
    this.group.add(rim, rim.target);

    const fill = new THREE.SpotLight(0x9db8e6, 520, 36, 0.7, 0.8, 1.5);
    fill.position.set(-7, 4.5, 6);
    fill.target.position.set(0, 0.8, 0);
    fill.castShadow = false;
    this.group.add(fill, fill.target);

    // Floating dust motes catch the rim light.
    const dustCount = this.settings.preset === 'low' ? 60 : 150;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const radius = 2 + Math.random() * 8;
      const angle = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = Math.random() * 5;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dustMaterial = new THREE.PointsMaterial({
      color: 0xe7c983,
      size: 0.035,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.dust = new THREE.Points(dustGeometry, dustMaterial);
    this.group.add(this.dust);

    this.group.add(this.turntable);
  }

  setCar(carId: string): void {
    if (carId === this.carId && this.carVisual) return;
    this.carId = carId;
    this.disposeCar();
    const car = getCarById(carId);
    const visual = createCarVisual(car, car.paint, car.accent);
    visual.root.position.y = PLATFORM_TOP + rideHeight(car);
    visual.root.rotation.y = 0.42;
    visual.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    this.turntable.add(visual.root);
    this.carVisual = visual;

    // Optional GLB body swap for the showroom preview.
    if (car.modelUrl) {
      const generation = ++this.modelGeneration;
      loadGLB(car.modelUrl).then((model) => {
        if (generation !== this.modelGeneration || !this.carVisual) {
          disposeObject3D(model);
          return;
        }
        const p = car.physics;
        fitModelToChassis(model, {
          width: p.chassisHalf.x * 2,
          height: p.chassisHalf.y * 2,
          length: p.chassisHalf.z * 2,
          yOffset: -rideHeight(car),
          yaw: car.modelYaw ?? 0,
        });
        for (const child of [...visual.bodyGroup.children]) disposeObject3D(child);
        visual.bodyGroup.add(model);
        for (const wheel of visual.wheels) wheel.pivot.visible = false;
      });
    }
  }

  private disposeCar(): void {
    if (!this.carVisual) return;
    this.turntable.remove(this.carVisual.root);
    this.carVisual.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
      }
    });
    this.carVisual = null;
  }

  update(camera: THREE.PerspectiveCamera, dt: number): void {
    this.elapsed += dt;
    this.turntable.rotation.y = this.elapsed * 0.22 + 0.4;

    if (this.dust) this.dust.rotation.y = this.elapsed * 0.02;

    const orbit = 0.62 + Math.sin(this.elapsed * 0.12) * 0.24;
    const radius = 7.6;
    const height = 1.72 + Math.sin(this.elapsed * 0.17) * 0.06;
    camera.position.set(Math.sin(orbit) * radius, height, Math.cos(orbit) * radius);

    const focus = new THREE.Vector3(0, 0.78, 0);
    this.tempForward.copy(focus).sub(camera.position).normalize();
    this.tempRight.crossVectors(this.tempForward, new THREE.Vector3(0, 1, 0)).normalize();
    const wide = window.innerWidth > 980;
    const shift = wide ? this.shift : 0;
    focus.addScaledVector(this.tempRight, -shift);

    camera.lookAt(focus);
    camera.fov = wide ? 38 : 46;
    camera.updateProjectionMatrix();
  }

  setCameraShift(shift: number): void {
    this.shift = shift;
  }

  dispose(): void {
    this.disposeCar();
    this.dust?.geometry.dispose();
    const dustMaterial = this.dust?.material as THREE.PointsMaterial | undefined;
    dustMaterial?.dispose();
    this.dust = null;

    this.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const standard = material as THREE.MeshStandardMaterial;
          standard.map?.dispose();
          material.dispose();
        }
      }
    });
    this.group.removeFromParent();
  }
}

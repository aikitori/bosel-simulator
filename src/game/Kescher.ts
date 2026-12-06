/**
 * Minispiel „Kloot in de Sloot“: Die Kugel versinkt im trüben Graben und rollt langsam über den Grund.
 * Man fischt blind: Kescher mit dem Finger führen, loslassen zum Fischen. Ab und zu steigen Blasen
 * über der Kugel auf, nach jedem Fehlversuch deutlich mehr – dazu „warm/kalt“. Drei Versuche, 15 Sekunden.
 *
 * Eigene kleine Three.js-Szene: Blick schräg von oben in den Graben, die Strömung läuft
 * von links nach rechts (+x). Wasserspiegel bei y = 0, Grabenmitte bei z = 0.
 */
import * as THREE from 'three';
import { loadAssets, type Assets, type Part } from './assets';
import { buzz, sound } from './audio';
import { BALL_RADIUS } from './physics';
import { ballTexture } from './Scene3D';

const TIME = 15;
const TRIES = 3;
/** Halbe Breite des Wasserspiegels (m). */
const WATER = 0.62;
/** Kescherring (m). */
const NET_RADIUS = 0.15;
/** Etwas größer als im Spiel, damit man sie im Graben gut sieht. */
const BALL = BALL_RADIUS * 1.25;
/** Kescher sitzt etwas über dem Finger, damit man ihn sieht (px). */
const FINGER_OFFSET = 70;
/** Höhe, in der der Kescher über dem Wasser schwebt. */
const HOVER = 0.12;

/** Abstand des Weidezauns hinter dem Graben. */
const FENCE = 3.6;

const SKY_TOP = new THREE.Color(0x6fa3d8);
const SKY_HORIZON = new THREE.Color(0xd9e8ef);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Kleiner deterministischer Zufall, damit der Graben bei jedem Mal gleich aussieht. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Querschnitt des Grabens: (z, Höhe). Vorne (z > 0) die eigene Böschung, hinten die Weide. */
const PROFILE: [number, number][] = [
  [-60, 0.36],
  [-6, 0.36],
  [-2.2, 0.34],
  [-1.3, 0.3],
  [-1.0, 0.22],
  [-0.78, 0.08],
  [-0.62, -0.06],
  [-0.45, -0.32],
  [0, -0.42],
  [0.45, -0.32],
  [0.62, -0.06],
  [0.8, 0.1],
  [1.02, 0.36],
  [1.3, 0.52],
  [3, 0.56],
  [6, 0.6],
];

function profileHeight(z: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const [z1, h1] = PROFILE[i];
    if (z <= z1) {
      const [z0, h0] = PROFILE[i - 1];
      const t = (z - z0) / (z1 - z0);
      const s = t * t * (3 - 2 * t);
      return h0 + (h1 - h0) * s;
    }
  }
  return PROFILE[PROFILE.length - 1][1];
}

/** Böschungen und Wiese als ein Gitter, Grasstextur mit Schlamm am Wasser. */
function buildBanks(grass: THREE.Texture | null): THREE.Mesh {
  const xs: number[] = [];
  for (let x = -24; x <= 24; x += 0.25) xs.push(x);
  const zs: number[] = [];
  const arc = new Map<number, number>();
  for (let z = -60; z < -6; z += 3) zs.push(z);
  for (let z = -6; z <= 6; z += 0.08) zs.push(z);
  let len = 0;
  zs.forEach((z, i) => {
    if (i > 0) len += Math.hypot(z - zs[i - 1], profileHeight(z) - profileHeight(zs[i - 1]));
    arc.set(z, len);
  });
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const grassCol = new THREE.Color(0x9cbf6a);
  const farCol = new THREE.Color(0x8fb35e);
  const mud = new THREE.Color(0x4a3b28);
  const wetMud = new THREE.Color(0x2f2a1e);
  const c = new THREE.Color();
  for (const z of zs) {
    for (const x of xs) {
      const base = profileHeight(z);
      // Unebenheiten nur an Land
      const bump = base > 0 ? (Math.sin(x * 2.1 + z * 3.3) * 0.5 + Math.sin(x * 5.7 - z * 1.3) * 0.3) * 0.025 * Math.min(1, base * 3) : 0;
      const y = base + bump;
      pos.push(x, y, z);
      uv.push(x * 0.45, arc.get(z)! * 0.45);
      if (y < -0.02) c.copy(wetMud);
      else if (y < 0.16) c.copy(mud).lerp(grassCol, Math.max(0, (y - 0.02) / 0.14) ** 2);
      else c.copy(z < -3 ? farCol : grassCol);
      // etwas Fleckigkeit
      const n = Math.sin(x * 0.9 + z * 1.7) * Math.sin(x * 0.37 - z * 0.8);
      c.multiplyScalar(0.92 + n * 0.1);
      col.push(c.r, c.g, c.b);
    }
  }
  const idx: number[] = [];
  const nx = xs.length;
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 0.95 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Kachelbare Normalenkarte für kleine Wellen. */
function waterNormals(): THREE.CanvasTexture {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const r = rng(7);
  const waves = Array.from({ length: 14 }, () => ({
    kx: Math.round(1 + r() * 7) * (r() < 0.5 ? -1 : 1),
    ky: Math.round(1 + r() * 7) * (r() < 0.5 ? -1 : 1),
    a: 0.4 + r(),
    p: r() * Math.PI * 2,
  }));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const ph = ((w.kx * x + w.ky * y) / N) * Math.PI * 2 + w.p;
        const k = Math.cos(ph) * w.a;
        dx += k * w.kx;
        dy += k * w.ky;
      }
      const n = new THREE.Vector3(-dx * 0.012, -dy * 0.012, 1).normalize();
      const o = (y * N + x) * 4;
      img.data[o] = (n.x * 0.5 + 0.5) * 255;
      img.data[o + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[o + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Himmel als Verlauf – dient auch als Umgebung für Spiegelungen auf Wasser und Kugel. */
function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, `#${SKY_TOP.getHexString()}`);
  g.addColorStop(0.48, `#${SKY_HORIZON.getHexString()}`);
  g.addColorStop(0.52, '#7d8f62');
  g.addColorStop(1, '#3d4a30');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Trübes Grabenwasser: braungrüne Schlieren, in x kachelbar. */
function murkTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4c5436';
  ctx.fillRect(0, 0, W, H);
  const r = rng(5);
  for (let i = 0; i < 90; i++) {
    const x = r() * W;
    const y = r() * H;
    const rad = 6 + r() * 22;
    const tone = r() < 0.5 ? '96, 78, 46' : '62, 84, 58';
    for (const dx of [-W, 0, W]) {
      const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, rad);
      g.addColorStop(0, `rgba(${tone}, ${0.25 + r() * 0.3})`);
      g.addColorStop(1, `rgba(${tone}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x + dx - rad, y - rad, rad * 2, rad * 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Weicher runder Fleck als Alpha-Textur (Schlammwolken). */
function softDot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.5, '#999');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Netzmaschen als Alpha-Textur. */
function meshTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 32, 32);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(32, 32);
  ctx.moveTo(32, 0);
  ctx.lineTo(0, 32);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(18, 5);
  return t;
}

/** Kescher: Ring, Netzbeutel, Stiel. Ursprung = Ringmitte. */
function buildNet(): { group: THREE.Group; ring: THREE.Mesh; bag: THREE.Mesh } {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, metalness: 0.7, roughness: 0.35 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(NET_RADIUS, 0.009, 8, 48).rotateX(Math.PI / 2), metal);
  ring.castShadow = true;
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    prof.push(new THREE.Vector2(NET_RADIUS * Math.cos(t * Math.PI * 0.5) ** 0.7 + 0.001, -t * 0.2));
  }
  const bag = new THREE.Mesh(
    new THREE.LatheGeometry(prof.reverse(), 32),
    new THREE.MeshStandardMaterial({ color: 0xf0ece0, alphaMap: meshTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }),
  );
  bag.castShadow = true;
  // Stiel zeigt nach rechts vorne zum Spieler
  const dir = new THREE.Vector3(0.55, 0.55, 1).normalize();
  const len = 2.4;
  const stick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.016, len, 10),
    new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.6 }),
  );
  stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const start = new THREE.Vector3(dir.x, 0, dir.z).normalize().multiplyScalar(NET_RADIUS);
  stick.position.copy(start).addScaledVector(dir, len / 2);
  stick.castShadow = true;
  // Hülse zwischen Ring und Stiel
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.09, 10), metal);
  sleeve.quaternion.copy(stick.quaternion);
  sleeve.position.copy(start).addScaledVector(dir, 0.045);
  group.add(ring, bag, stick, sleeve);
  return { group, ring, bag };
}

/** Teile eines Modells als InstancedMesh an mehreren Stellen. */
function instanced(parts: Part[], spots: THREE.Matrix4[]): THREE.Object3D {
  const g = new THREE.Group();
  for (const p of parts) {
    const m = new THREE.InstancedMesh(p.geometry, p.material, spots.length);
    spots.forEach((s, i) => m.setMatrixAt(i, s.clone().multiply(p.matrix)));
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** Bäume, Zaun und Kühe hinter dem Graben. */
function buildBackdrop(assets: Assets | null): THREE.Object3D {
  const g = new THREE.Group();
  const r = rng(3);
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a6248, roughness: 0.9 });
  // Weidezaun
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 6), wood, 40);
  for (let i = 0; i < 40; i++) {
    const x = -24 + i * 1.2 + (r() - 0.5) * 0.15;
    posts.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, profileHeight(-FENCE) + 0.4, -FENCE), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.08, 0, (r() - 0.5) * 0.08)), new THREE.Vector3(1, 1, 1)));
  }
  posts.castShadow = true;
  g.add(posts);
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x555555 });
  for (const h of [0.95, 1.35]) {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 40, 4).rotateZ(Math.PI / 2), wireMat);
    wire.position.set(0, profileHeight(-FENCE) + h - 0.6, -FENCE);
    g.add(wire);
  }
  if (!assets) return g;
  const spot = (x: number, z: number, s = 1, rot = r() * Math.PI * 2) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, profileHeight(z), z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s, s));
  // Kopfweiden-artige Baumreihe und Pappeln weiter hinten
  const round: THREE.Matrix4[] = [];
  const poplar: THREE.Matrix4[] = [];
  const bush: THREE.Matrix4[] = [];
  for (let x = -30; x < 30; x += 4 + r() * 3) round.push(spot(x, -17 - r() * 4, 0.6 + r() * 0.25));
  for (let x = -50; x < 50; x += 6 + r() * 5) poplar.push(spot(x, -34 - r() * 8, 0.8 + r() * 0.3));
  for (let x = -30; x < 30; x += 3 + r() * 5) bush.push(spot(x, -13 - r() * 3, 0.6 + r() * 0.4));
  g.add(instanced(assets.trees.round, round), instanced(assets.trees.poplar, poplar), instanced(assets.trees.bush, bush));
  const cows: THREE.Matrix4[] = [spot(-2.2, -10, 1, 0.4), spot(1.6, -13, 1, 2.6), spot(5, -9, 1, -1.2)];
  g.add(instanced(assets.cow, cows));
  return g;
}

/** Schilf und Rohrkolben entlang der Ufer; schwanken im Wind. */
class Reeds {
  readonly mesh: THREE.InstancedMesh;
  readonly heads: THREE.InstancedMesh;
  private readonly base: { x: number; y: number; z: number; h: number; lean: number; yaw: number; ph: number; head: number }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor() {
    const r = rng(11);
    const blade = new THREE.ConeGeometry(0.012, 1, 3).translate(0, 0.5, 0);
    const add = (x: number, z: number, h: number, head: boolean) => {
      this.base.push({ x, y: profileHeight(z) - 0.03, z, h, lean: (r() - 0.5) * 0.35, yaw: r() * Math.PI * 2, ph: r() * 6, head: head ? 1 : 0 });
    };
    // hinten dicht, vorne nur kurze Halme, damit man den Graben sieht
    for (let x = -12; x < 12; x += 0.05 + r() * 0.05) {
      // in Büscheln: mal dicht, mal Lücken
      if (Math.sin(x * 1.3) + Math.sin(x * 0.47) < -0.6) continue;
      const z = -0.7 - r() * 0.45;
      add(x, z, 0.25 + r() * 0.55, r() < 0.07);
    }
    for (let x = -12; x < 12; x += 0.06 + r() * 0.1) {
      const z = 0.68 + r() * 0.35;
      add(x, z, 0.12 + r() * 0.22, false);
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    this.mesh = new THREE.InstancedMesh(blade, mat, this.base.length);
    const c = new THREE.Color();
    this.base.forEach((_, i) => this.mesh.setColorAt(i, c.setHSL(0.2 + r() * 0.08, 0.45, 0.28 + r() * 0.15)));
    this.mesh.castShadow = true;
    const nHeads = this.base.filter((b) => b.head).length;
    this.heads = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.022, 0.12, 4, 8), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 }), nHeads);
    this.heads.castShadow = true;
    this.update(0);
  }

  update(t: number): void {
    let k = 0;
    this.base.forEach((b, i) => {
      const sway = Math.sin(t * 1.6 + b.ph + b.x * 0.8) * 0.06 * b.h;
      this.e.set(b.lean + sway, b.yaw, sway * 0.5);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(b.x, b.y, b.z), this.q, this.s.set(1, b.h, 1));
      this.mesh.setMatrixAt(i, this.m);
      if (b.head) {
        const tip = new THREE.Vector3(0, b.h * 0.86, 0).applyQuaternion(this.q).add(this.v);
        this.m.compose(tip, this.q, this.s.set(1, 1, 1));
        this.heads.setMatrixAt(k++, this.m);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }
}

/** Startet das Minispiel; liefert `true`, wenn die Kugel gefischt wurde. */
export async function kescher(host: HTMLElement, ballColor: string): Promise<boolean> {
  const assets = await loadAssets().catch(() => null);
  return new Promise((resolve) => {
    const root = el('div', 'kescher');
    const head = el('div', 'kescher-head');
    const status = el('div', 'kescher-status');
    const canvas = el('canvas', 'kescher-canvas');
    root.append(head, canvas, status);
    host.append(root);

    // ---------- Szene ----------
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const scene = new THREE.Scene();
    const sky = skyTexture();
    scene.background = sky;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(sky).texture;
    pmrem.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.6;
    scene.fog = new THREE.Fog(SKY_HORIZON, 18, 60);

    const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 200);
    scene.add(new THREE.HemisphereLight(0xdcecff, 0x4d5f34, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.position.set(-5, 3.2, -3.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 25 });
    scene.add(sun);

    scene.add(buildBanks(assets?.textures.grass ?? null));
    scene.add(buildBackdrop(assets));
    const reeds = new Reeds();
    scene.add(reeds.mesh, reeds.heads);

    // Trübes Wasser: Schlammschlieren als Farbtextur, kleine Wellen als Normalenkarte
    const normals = waterNormals();
    normals.repeat.set(10, 1.6);
    const murk = murkTexture();
    murk.repeat.set(4, 0.7);
    const waterMat = new THREE.MeshStandardMaterial({
      map: murk,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.97,
      normalMap: normals,
      normalScale: new THREE.Vector2(0.35, 0.35),
      depthWrite: false,
      envMapIntensity: 1.2,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(48, 1.8).rotateX(-Math.PI / 2), waterMat);
    water.renderOrder = 2;
    scene.add(water);

    // Entengrütze treibt mit
    const r = rng(Date.now() & 0xffff);
    const weedN = 220;
    const weeds = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 7).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x86b83e, roughness: 0.7 }), weedN);
    const weedData = Array.from({ length: weedN }, () => {
      // eher am Rand
      const side = r() < 0.5 ? -1 : 1;
      const z = side * (WATER - 0.02 - Math.abs(r() - r()) * WATER * 1.4);
      return { x: (r() - 0.5) * 8, z, s: 0.008 + r() * 0.012 };
    });
    weeds.renderOrder = 3;
    scene.add(weeds);

    // Kugel
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL, 28, 18), new THREE.MeshStandardMaterial({ map: ballTexture(ballColor), roughness: 0.3, envMapIntensity: 1.2 }));
    ballMesh.castShadow = true;
    scene.add(ballMesh);

    // Kescher
    const net = buildNet();
    scene.add(net.group);

    // Kreiswellen, Schlammwolken, Spritzer, Luftblasen
    const ringGeo = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
    const discGeo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    const soft = softDot();
    const fx: { mesh: THREE.Mesh; t: number; life: number; size: number; alpha: number; drift: number }[] = [];
    const addFx = (geo: THREE.BufferGeometry, mat: THREE.MeshBasicMaterial, x: number, z: number, size: number, life: number, alpha: number, drift: number, y: number) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 4;
      scene.add(mesh);
      fx.push({ mesh, t: 0, life, size, alpha, drift });
    };
    const ripple = (x: number, z: number, size: number, life = 1.2) =>
      addFx(ringGeo, new THREE.MeshBasicMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0, depthWrite: false }), x, z, size, life, 0.45, 0, 0.004);
    /** Aufgewirbelter Schlamm, wo der Kescher den Grund berührt hat. */
    const mud = (x: number, z: number) => {
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0x6b5232, alphaMap: soft, transparent: true, opacity: 0, depthWrite: false });
        addFx(discGeo, mat, x + (r() - 0.5) * 0.1, z + (r() - 0.5) * 0.1, 0.22 + r() * 0.12, 2.6 + r(), 0.75, 0.35, 0.002);
      }
    };
    const dropN = 80;
    const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshStandardMaterial({ color: 0xc8d2c0, roughness: 0.1, transparent: true, opacity: 0.85 }), dropN);
    drops.renderOrder = 5;
    const dropData = Array.from({ length: dropN }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 99, s: 0 }));
    let nextDrop = 0;
    const splash = (x: number, y: number, z: number, n: number, speed: number) => {
      for (let i = 0; i < n; i++) {
        const d = dropData[nextDrop++ % dropN];
        const a = r() * Math.PI * 2;
        const h = 0.3 + r() * 0.7;
        d.p.set(x + Math.cos(a) * 0.05, y, z + Math.sin(a) * 0.05);
        d.v.set(Math.cos(a) * speed * h, speed * (1.2 + r()), Math.sin(a) * speed * h);
        d.t = 0;
        d.s = 0.006 + r() * 0.01;
      }
    };
    scene.add(drops);
    const bubbleN = 60;
    const bubbles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xe6efe0, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.8, envMapIntensity: 2 }),
      bubbleN,
    );
    bubbles.renderOrder = 5;
    const bubbleData = Array.from({ length: bubbleN }, () => ({ x: 0, z: 0, t: 99, delay: 0, life: 1, s: 0 }));
    let nextBubble = 0;
    /** Luftblasen steigen über der Kugel auf (mit etwas Streuung, damit es nicht zu leicht wird). */
    const bubbleUp = (x: number, z: number, n: number, spread: number, over = 0.6, big = 1) => {
      for (let i = 0; i < n; i++) {
        const b = bubbleData[nextBubble++ % bubbleN];
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * spread;
        b.x = x + Math.cos(a) * d;
        b.z = THREE.MathUtils.clamp(z + Math.sin(a) * d, -WATER + 0.03, WATER - 0.03);
        b.t = 0;
        b.delay = r() * over;
        b.life = 0.5 + r() * 0.5;
        b.s = (0.007 + r() * 0.012) * big;
      }
    };
    scene.add(bubbles);

    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      // im Hochformat näher ran, im Querformat höher und steiler, damit der ganze Graben ins Bild passt
      if (camera.aspect < 1) {
        camera.fov = 60;
        camera.position.set(0, 1.0, 1.5);
        camera.lookAt(0, 0.02, -0.75);
      } else {
        // Neigung so, dass vorderes Ufer bis Weide ins Bild passen
        camera.fov = 50;
        camera.position.set(0, 1.45, 1.55);
        camera.rotation.set(-0.8, 0, 0);
      }
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    resize();
    window.addEventListener('resize', resize);

    /** Schnittpunkt eines Bildschirmpunkts mit der Ebene y = h. */
    const ray = new THREE.Raycaster();
    const hit = (px: number, py: number, h: number): THREE.Vector3 | null => {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1), camera);
      const p = new THREE.Vector3();
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), p) ? p : null;
    };
    /** Sichtbarer Bereich des Wassers in x. */
    const span = () => {
      // Kamera steht bei x = 0 ohne Rollen: Bildschirm-x wächst linear mit Welt-x
      const k = new THREE.Vector3(1, 0, 0).project(camera).x;
      const half = k > 0 ? 1 / k : 1;
      return { min: -half, max: half };
    };

    // ---------- Spielzustand ----------
    const sp = span();
    const width = sp.max - sp.min;
    const flow = 0.12;
    const lim = WATER - BALL - 0.06;
    // Kugel sinkt sichtbar ab und liegt dann im Trüben; sie rollt langsam mit der Strömung
    const ball = {
      x: sp.min + width * (0.25 + r() * 0.5),
      z: (r() - 0.5) * lim * 1.4,
      vx: (r() < 0.5 ? -1 : 1) * width * 0.025,
      vz: (r() - 0.5) * 0.05,
      sink: 0,
      nextBubble: 2.2,
    };
    const netPos = new THREE.Vector3(0, HOVER, 0.25);
    const netTarget = netPos.clone();
    let down = false;
    let dip = -1;
    let caught = false;
    let tries = TRIES;
    let left = TIME;
    let done = false;
    let hintAt = -1;
    splash(ball.x, 0, ball.z, 14, 0.4);
    ripple(ball.x, ball.z, 0.4, 1.4);
    ripple(ball.x, ball.z, 0.25, 1.0);

    const hint = el('p', '', 'Die Kugel ist im trüben Wasser versunken. Achte auf die Blasen!');
    head.replaceChildren(el('h2', '', 'Kloot in de Sloot!'), hint);

    const setStatus = () => {
      status.innerHTML = '';
      const bar = el('div', 'kescher-time');
      const fill = el('div');
      fill.style.width = `${(left / TIME) * 100}%`;
      bar.append(fill);
      status.append(bar, el('span', '', `Versuche: ${'●'.repeat(tries)}${'○'.repeat(TRIES - tries)}`));
    };
    setStatus();

    const cleanup = () => {
      window.removeEventListener('resize', resize);
      renderer.setAnimationLoop(null);
      const own = new Set<THREE.Object3D>([weeds, drops, bubbles, reeds.mesh, reeds.heads]);
      scene.traverse((o) => {
        // Assets (Bäume, Kühe) gehören dem Spiel und bleiben
        if (o instanceof THREE.Mesh && (!(o instanceof THREE.InstancedMesh) || own.has(o))) o.geometry.dispose();
      });
      for (const t of [normals, murk, soft, sky]) t.dispose();
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      root.remove();
    };

    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      head.replaceChildren(el('h2', '', ok ? 'Gefischt!' : 'Kugel verloren'), el('p', '', ok ? 'Weiter ohne Strafe.' : 'Das kostet einen Strafwurf.'));
      root.classList.add(ok ? 'won' : 'lost');
      setTimeout(() => {
        cleanup();
        resolve(ok);
      }, 1700);
    };

    const pointer = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const p = hit(e.clientX - rect.left, e.clientY - rect.top - FINGER_OFFSET, HOVER);
      if (!p) return;
      const s = span();
      netTarget.set(THREE.MathUtils.clamp(p.x, s.min, s.max), HOVER, THREE.MathUtils.clamp(p.z, -WATER - 0.1, WATER + 0.25));
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (done || dip >= 0) return;
      canvas.setPointerCapture(e.pointerId);
      down = true;
      pointer(e);
      netPos.copy(netTarget);
    });
    canvas.addEventListener('pointermove', (e) => down && pointer(e));
    const release = () => {
      if (!down || done) return;
      down = false;
      dip = 0;
      sound.splash();
      const d = Math.hypot(ball.x - netPos.x, ball.z - netPos.z);
      if (d < NET_RADIUS + BALL * 0.4) {
        caught = true;
        buzz(60);
        return;
      }
      buzz(25);
      tries--;
      setStatus();
      // Hinweis: kurz danach steigen Blasen über der Kugel auf, je näher, desto mehr
      const near = d < 0.3 ? 'Ganz nah dran!' : d < 0.6 ? 'Warm …' : 'Kalt – wo steigen die Blasen auf?';
      hint.textContent = tries > 0 ? near : 'Daneben …';
      hintAt = DIP * 0.5;
      hintStrength = d < 0.3 ? 14 : d < 0.6 ? 10 : 7;
    };
    let hintStrength = 0;
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    // Dev-Hook für Browser-Tests: Kescher an eine Stelle führen und fischen
    if (import.meta.env.DEV) {
      const w = window as unknown as { kescherAt: (x: number, z: number, release?: boolean) => void; kescherBall: () => { x: number; z: number } };
      w.kescherAt = (x, z, rel = true) => {
        down = true;
        netTarget.set(x, HOVER, z);
        netPos.copy(netTarget);
        if (rel) release();
      };
      w.kescherBall = () => ({ x: ball.x, z: ball.z });
    }

    // ---------- Ablauf ----------
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    let statusTimer = 0;
    let time = 0;
    let last = performance.now();
    const DIP = 0.85;
    /** Tiefe, in der die Kugel am Grund liegt. */
    const FLOOR = -0.3;

    const frame = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      const s = span();

      if (!done) {
        left -= dt;
        if (left <= 0) {
          left = 0;
          finish(false);
        }
        if (++statusTimer % 6 === 0) setStatus();
      }

      // Kugel sinkt ab und rollt dann langsam über den Grund
      if (!caught) {
        ball.sink = Math.min(1, ball.sink + dt / 1.1);
        const k = ball.sink * ball.sink;
        ball.x += ball.vx * dt * k;
        ball.z += ball.vz * dt * k;
        if (Math.abs(ball.z) > lim) {
          ball.vz = -ball.vz;
          ball.z = THREE.MathUtils.clamp(ball.z, -lim, lim);
        }
        const edge = width * 0.38;
        if (Math.abs(ball.x) > edge) {
          ball.vx = -Math.sign(ball.x) * Math.abs(ball.vx);
          ball.x = THREE.MathUtils.clamp(ball.x, -edge, edge);
        }
        ballMesh.position.set(ball.x, -BALL * 0.3 + (FLOOR + BALL * 0.3) * k, ball.z);
        ballMesh.rotation.z -= (ball.vx * dt * k) / BALL;
        // ab und zu ein paar Blasen als leiser Hinweis
        if (!done && ball.sink >= 1 && (ball.nextBubble -= dt) <= 0) {
          ball.nextBubble = 2.2 + r() * 1.6;
          bubbleUp(ball.x, ball.z, 2 + Math.floor(r() * 2), 0.06, 0.4);
        }
        if (ball.sink < 1 && r() < dt * 12) bubbleUp(ball.x, ball.z, 1, 0.03, 0);
      }
      if (hintAt >= 0 && (hintAt -= dt) < 0) {
        bubbleUp(ball.x, ball.z, hintStrength, 0.05, 1.1, 1.4);
        ripple(ball.x, ball.z, 0.3, 1.4);
        ball.nextBubble = 2.5;
      }

      // Kescher folgt dem Finger, beim Loslassen ein Schwung bis auf den Grund und wieder hoch
      netPos.lerp(netTarget, 1 - Math.exp(-dt * 22));
      let y = HOVER;
      let tilt = 0.18;
      if (dip >= 0) {
        dip += dt;
        const t = dip / DIP;
        const low = FLOOR + 0.12;
        if (t < 0.3) y = HOVER + (low - HOVER) * Math.sin((t / 0.3) * Math.PI * 0.5);
        else y = low + ((caught ? 0.5 : HOVER + 0.08) - low) * Math.sin(Math.min(1, (t - 0.3) / 0.7) * Math.PI * 0.5);
        tilt = 0.18 - Math.sin(Math.min(1, t) * Math.PI) * 0.35;
        const crossed = (f: number) => dip - dt < DIP * f && dip >= DIP * f;
        if (crossed(0.12)) {
          splash(netPos.x, 0, netPos.z, 28, 0.55);
          ripple(netPos.x, netPos.z, 0.45, 1.3);
          ripple(netPos.x, netPos.z, 0.3, 0.9);
        }
        if (crossed(0.3)) mud(netPos.x, netPos.z);
        if (crossed(0.62)) {
          // Kescher kommt wieder heraus
          splash(netPos.x, 0, netPos.z, caught ? 24 : 12, 0.35);
          ripple(netPos.x, netPos.z, 0.3, 1);
        }
        if (caught && dip >= DIP) {
          if (!done) finish(true);
          // im Netz tropft es nach
          if (r() < dt * 14) splash(netPos.x + (r() - 0.5) * 0.15, y - 0.15, netPos.z + (r() - 0.5) * 0.15, 1, 0.05);
          y += Math.sin(time * 2) * 0.01;
        } else if (dip >= DIP) {
          dip = -1;
          if (tries <= 0) finish(false);
        }
      }
      net.group.position.set(netPos.x, y, netPos.z);
      net.group.rotation.set(tilt, 0, -0.08);
      if (caught && dip >= DIP * 0.3) {
        // Kugel im Beutel
        const bottom = new THREE.Vector3(0, -0.13, 0).applyEuler(net.group.rotation).add(net.group.position);
        ballMesh.position.lerp(bottom, 1 - Math.exp(-dt * 25));
      }

      // Entengrütze treibt mit
      weedData.forEach((w, i) => {
        w.x += flow * 0.85 * dt;
        if (w.x > s.max + 0.5) w.x -= s.max - s.min + 1;
        m4.compose(v.set(w.x, 0.002, w.z), q.setFromAxisAngle(up, i), sc.set(w.s, 1, w.s * 0.85));
        weeds.setMatrixAt(i, m4);
      });
      weeds.instanceMatrix.needsUpdate = true;

      // Wellen, Schlamm, Spritzer, Blasen
      for (let i = fx.length - 1; i >= 0; i--) {
        const f = fx[i];
        f.t += dt;
        const k = f.t / f.life;
        if (k >= 1) {
          scene.remove(f.mesh);
          (f.mesh.material as THREE.Material).dispose();
          fx.splice(i, 1);
          continue;
        }
        const size = f.size * (0.25 + (f.drift ? Math.sqrt(k) : k));
        f.mesh.scale.set(size, 1, size);
        f.mesh.position.x += flow * f.drift * dt;
        // Schlamm quillt erst auf und verblasst dann langsam
        (f.mesh.material as THREE.MeshBasicMaterial).opacity = f.alpha * (f.drift ? Math.min(1, k * 8) * (1 - k) : 1 - k);
      }
      dropData.forEach((d, i) => {
        if (d.t < 5) {
          d.t += dt;
          d.v.y -= 9.81 * dt;
          d.p.addScaledVector(d.v, dt);
          if (d.p.y < 0 && d.v.y < 0) d.t = 99;
        }
        m4.compose(d.p, q.identity(), sc.setScalar(d.t < 5 ? d.s : 0));
        drops.setMatrixAt(i, m4);
      });
      drops.instanceMatrix.needsUpdate = true;
      bubbleData.forEach((b, i) => {
        let size = 0;
        if (b.t < 5) {
          b.t += dt;
          const age = b.t - b.delay;
          if (age > b.life) {
            b.t = 99;
            ripple(b.x, b.z, b.s * 9, 0.6);
          } else if (age > 0) {
            size = b.s * Math.min(1, age * 8) * (1 + Math.sin(age * 30) * 0.08);
            b.x += flow * 0.6 * dt;
          }
        }
        m4.compose(v.set(b.x, 0, b.z), q.identity(), sc.set(size, size * 0.8, size));
        bubbles.setMatrixAt(i, m4);
      });
      bubbles.instanceMatrix.needsUpdate = true;

      normals.offset.x -= flow * dt * 0.2;
      normals.offset.y = Math.sin(time * 0.3) * 0.02;
      murk.offset.x -= (flow * dt * murk.repeat.x) / 48;
      reeds.update(time);
      renderer.render(scene, camera);
    };
    renderer.setAnimationLoop(frame);
  });
}

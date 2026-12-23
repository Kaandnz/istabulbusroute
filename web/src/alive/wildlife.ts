/** Şehrin canlıları ve sürprizleri: martılar, yunuslar, geçen uçak, havai fişek. */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  RingGeometry,
  ShaderMaterial,
} from "three";
import { Kit } from "./kit";
import { clamp, type Frame, smooth, steps, toWorld } from "./space";
import type { Rider } from "./traffic";

const FLOCK = 6;
const FLOCKS = 8;

/** Vapurların peşindeki martılar ve iskelelerde dönen birkaç sürü. */
export class Gulls {
  readonly mesh: InstancedMesh;
  private time = { value: 0 };
  private m = new Matrix4();
  /** Martının hep uçtuğu iskeleler. */
  private piers = [[28.9744, 41.0178], [28.9779, 41.0222], [29.0165, 40.9925], [29.0072, 41.0420]].map(([lon, lat]) => toWorld(lon, lat));

  constructor() {
    const white = "#ffffff";
    const gray = "#aebac1";
    const kit = new Kit()
      .ball(white, [0, 0, 0], [0.62, 0.17, 0.17], 1)
      .ball(white, [0.55, 0, 0.1], [0.2, 0.14, 0.14], 1)
      .cone("#f2a72c", [0.72, 0, 0.0], 0.06, 0.24, 5)
      .faces(white, [[[-0.5, -0.1, 0], [-0.5, 0.1, 0], [-0.95, 0.2, 0.02], [-0.95, -0.2, 0.02]]]);
    for (const s of [-1, 1]) {
      kit.faces(gray, [[[0.3, s * 0.08, 0.06], [-0.25, s * 0.08, 0.06], [-0.2, s * 0.85, 0.06], [0.22, s * 0.85, 0.06]]]);
      kit.faces(gray, [[[0.22, s * 0.85, 0.06], [-0.2, s * 0.85, 0.06], [-0.32, s * 1.45, 0.06]]]);
      kit.faces("#2a3338", [[[0.0, s * 1.24, 0.061], [-0.28, s * 1.24, 0.061], [-0.4, s * 1.72, 0.061]]]);
    }
    const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float beat = float(gl_InstanceID) * 1.7;
          // Birkaç kanat çırpışı, sonra süzülüş
          float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.7 + beat));
          float flap = sin(uTime * 9.0 + beat) * mix(0.12, 0.62, glide) + 0.16;
          float reach = max(0.0, abs(transformed.y) - 0.08);
          transformed.z += reach * flap;`,
        );
    };
    this.mesh = new InstancedMesh(kit.done(), material, FLOCK * (FLOCKS + this.piers.length));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** @returns ekranda martı var mı */
  update(f: Frame, boats: Rider[]): boolean {
    const fade = smooth(12.9, 13.6, f.zoom);
    this.mesh.visible = fade > 0 && f.night < 0.85;
    if (!this.mesh.visible) return false;
    this.time.value = f.motion ? f.time : 0;
    const time = f.motion ? f.time : 3;
    const near = [...boats]
      .sort((a, b) => Math.hypot(a.x - f.center[0], a.y - f.center[1]) - Math.hypot(b.x - f.center[0], b.y - f.center[1]))
      .slice(0, FLOCKS);
    // Boyu vapurla birlikte büyür ama hep küçük kalır.
    const size = Math.max(1.1, steps([[13, 6], [15, 8.5], [17, 13], [18.5, 22]], f.zoom) * f.mpp) * fade * 0.62;
    let n = 0;
    const put = (x: number, y: number, z: number, angle: number, bank: number, s: number) => {
      this.m.makeRotationZ(angle).multiply(new Matrix4().makeRotationX(bank)).scale({ x: s, y: s, z: s } as never);
      this.m.setPosition(x, y, z);
      this.mesh.setMatrixAt(n++, this.m);
    };
    const circle = (cx: number, cy: number, cz: number, r: number, i: number, seed: number, s: number) => {
      const w = 0.32 + ((i * 37 + seed * 11) % 10) * 0.018;
      const a = time * w * (i % 2 ? 1 : -1) + i * 1.05 + seed;
      const rr = r * (0.55 + ((i * 53 + seed) % 10) * 0.07);
      const z = cz + Math.sin(time * 0.6 + i * 2.1) * r * 0.12 + (i % 3) * r * 0.11;
      const dir = i % 2 ? 1 : -1;
      put(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, z, a + (dir * Math.PI) / 2, -dir * 0.32, s);
    };
    near.forEach((b, k) => {
      // Simit atan biri varmış gibi hep kıçın arkasında dolanırlar.
      const back = b.length * 0.55;
      const [cx, cy] = [b.x - Math.cos(b.angle) * back, b.y - Math.sin(b.angle) * back];
      for (let i = 0; i < FLOCK; i++) circle(cx, cy, 15 * b.scale, b.length * 0.62, i, k * 1.3 + b.length * 0.001, size);
    });
    for (const [x, y] of this.piers) for (let i = 0; i < FLOCK - 1; i++) circle(x, y, 26 + size * 3, 60 + size * 7, i, x % 7, size);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    return f.motion;
  }
}

/** Boğaz'ın ortası, güneyden kuzeye. */
const STRAIT = (
  [[29.006, 41.0262], [29.0165, 41.0338], [29.0255, 41.0398], [29.0343, 41.0455], [29.0428, 41.0545], [29.0497, 41.0655], [29.0535, 41.0745], [29.0578, 41.0838], [29.0612, 41.0913]] as [number, number][]
).map(([lon, lat]) => toWorld(lon, lat));

function along(path: [number, number][], k: number): { x: number; y: number; angle: number } {
  const p = clamp(k) * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(p));
  const [a, b] = [path[i], path[i + 1]];
  const r = p - i;
  return { x: a[0] + (b[0] - a[0]) * r, y: a[1] + (b[1] - a[1]) * r, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/** Arada bir Boğaz'dan zıplayarak geçen üç yunus. */
export class Dolphins {
  readonly group = new Group();
  private pod: Mesh[] = [];
  private rings: Mesh[] = [];

  constructor() {
    const back = "#4e6d80";
    const belly = "#dfeaee";
    const kit = new Kit()
      .ball((_x, _y, z) => (z < -0.06 ? belly : back), [0, 0, 0], [1.15, 0.33, 0.36], 2)
      .ball(back, [1.12, 0, -0.03], [0.34, 0.12, 0.09], 1)
      .faces(back, [
        [[0.1, 0, 0.28], [-0.42, 0, 0.28], [-0.38, 0, 0.74]],
        [[-1.05, -0.06, 0], [-1.05, 0.06, 0], [-1.6, 0.5, 0.05], [-1.42, 0, 0.03]],
        [[-1.05, 0.06, 0], [-1.05, -0.06, 0], [-1.6, -0.5, 0.05], [-1.42, 0, 0.03]],
        [[0.45, 0.26, -0.12], [0.12, 0.28, -0.12], [0.02, 0.72, -0.3]],
        [[0.45, -0.26, -0.12], [0.12, -0.28, -0.12], [0.02, -0.72, -0.3]],
      ]);
    const skin = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    const geometry = kit.done();
    const ring = new RingGeometry(0.72, 1, 24);
    for (let i = 0; i < 3; i++) {
      const dolphin = new Mesh(geometry, skin);
      const splash = new Mesh(ring, new MeshBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false }));
      dolphin.renderOrder = 5;
      this.pod.push(dolphin);
      this.rings.push(splash);
      this.group.add(dolphin, splash);
    }
  }

  update(f: Frame): boolean {
    const [every, lasts] = [52, 21];
    const phase = f.time % every;
    this.group.visible = f.motion && f.zoom > 10.8 && phase < lasts;
    if (!this.group.visible) return f.motion && f.zoom > 10.8;
    const size = Math.max(3, steps([[11, 8], [13, 12], [15, 17], [17, 30]], f.zoom) * f.mpp);
    const start = ((Math.floor(f.time / every) * 0.37) % 0.55) + 0.05;
    const jump = 2.1; // sn
    this.pod.forEach((dolphin, i) => {
      const t = phase - i * 0.55;
      const n = Math.floor(t / jump);
      const k = (t / jump - n) / 0.68;
      const p = along(STRAIT, start + (phase / lasts) * 0.34);
      const side = (i - 1) * size * 1.5;
      const forward = ((k - 0.5) * 2.6 - i * 1.1) * size;
      const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)];
      const [x, y] = [p.x + c * forward - s * side, p.y + s * forward + c * side];
      const up = k >= 0 && k <= 1 && t > 0;
      dolphin.visible = up;
      if (up) {
        dolphin.position.set(x, y, Math.sin(k * Math.PI) * size * 1.9 - size * 0.2);
        dolphin.rotation.set(0, 0, 0);
        dolphin.rotateZ(p.angle);
        dolphin.rotateY(-Math.cos(k * Math.PI) * 0.95);
        dolphin.scale.setScalar(size * 0.62);
      }
      const ring = this.rings[i];
      const after = k > 0.86 ? (k - 0.86) / 0.6 : 2;
      ring.visible = t > 0 && after < 1;
      if (ring.visible) {
        ring.position.set(x, y, 0.1);
        ring.scale.setScalar(size * (0.35 + after * 1.5));
        (ring.material as MeshBasicMaterial).opacity = (1 - after) * 0.85;
      }
    });
    return true;
  }
}

/** Uzaktan bakarken ara sıra Sabiha Gökçen'e veya İstanbul Havalimanı'na süzülen uçak. */
export class Plane {
  readonly group = new Group();
  private plane: Mesh;
  private shade: Mesh;
  private routes: [[number, number], [number, number]][] = [
    [toWorld(28.62, 40.93), toWorld(29.3, 40.9)],
    [toWorld(29.32, 41.12), toWorld(28.74, 41.27)],
    [toWorld(28.7, 41.24), toWorld(29.36, 40.96)],
  ];

  constructor() {
    const white = "#fbfcfc";
    const red = "#d3202e";
    const kit = new Kit()
      .ball(white, [0, 0, 0], [1.5, 0.2, 0.2], 2)
      .faces(white, [
        [[0.4, 0.1, -0.04], [-0.2, 0.1, -0.04], [-0.72, 1.45, 0.06], [-0.5, 1.45, 0.06]],
        [[0.4, -0.1, -0.04], [-0.2, -0.1, -0.04], [-0.72, -1.45, 0.06], [-0.5, -1.45, 0.06]],
        [[-1.1, 0.05, 0.04], [-1.42, 0.05, 0.04], [-1.62, 0.55, 0.08], [-1.48, 0.55, 0.08]],
        [[-1.1, -0.05, 0.04], [-1.42, -0.05, 0.04], [-1.62, -0.55, 0.08], [-1.48, -0.55, 0.08]],
      ])
      .faces(red, [[[-0.95, 0, 0.12], [-1.45, 0, 0.1], [-1.68, 0, 0.62], [-1.42, 0, 0.62]]]);
    for (const s of [-1, 1]) kit.rod("#8f9da4", [0.28, s * 0.5, -0.12], [-0.12, s * 0.5, -0.12], 0.09, 8);
    const geometry = kit.done();
    this.plane = new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    this.shade = new Mesh(geometry, new MeshBasicMaterial({ color: "#0c1a22", transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide }));
    this.plane.renderOrder = 6;
    this.group.add(this.shade, this.plane);
  }

  update(f: Frame): boolean {
    const [every, lasts] = [95, 34];
    const phase = (f.time + 60) % every;
    const wanted = f.motion && f.zoom > 9.4 && f.zoom < 14.2;
    this.group.visible = wanted && phase < lasts;
    if (!this.group.visible) return false;
    const [a, b] = this.routes[Math.floor((f.time + 60) / every) % this.routes.length];
    const k = phase / lasts;
    const [x, y] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const size = 17 * f.mpp * Math.min(1, smooth(0, 0.08, k) + 0.001) * (1 - smooth(0.94, 1, k));
    const height = 1500 * (1 - k * 0.75);
    this.plane.position.set(x, y, height);
    this.plane.rotation.set(Math.sin(f.time * 0.8) * 0.05, 0.04, angle);
    this.plane.scale.setScalar(size);
    this.shade.position.set(x + height * 0.6, y - height * 0.8, 1);
    this.shade.rotation.z = angle;
    this.shade.scale.set(size * 0.94, size * 0.94, 0.001);
    return true;
  }
}

const SPARKS = 90;
const SHELLS = 9;

/** Boğaz'ın üstünde havai fişek; yılbaşı gecesi ve oyunu kusursuz bitirince. */
export class Fireworks {
  readonly points: Points;
  private until = 0;
  private material: ShaderMaterial;
  private spots = [[29.0165, 41.0338], [29.0343, 41.0455], [28.991, 41.022], [29.0428, 41.0545], [28.984, 41.0185]].map(([lon, lat]) => toWorld(lon, lat));

  constructor() {
    const n = SPARKS * SHELLS;
    const [position, base, color, seed] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 3), new Float32Array(n * 2)];
    const palette = ["#ffd34d", "#ff5a5a", "#6fd0ff", "#b98bff", "#7dffa6", "#ffffff"].map((c) => new Color(c));
    for (let s = 0; s < SHELLS; s++) {
      const [bx, by] = this.spots[s % this.spots.length];
      const tone = palette[(s * 5) % palette.length];
      for (let i = 0; i < SPARKS; i++) {
        const k = s * SPARKS + i;
        // Küre yüzeyine eşit dağılım
        const z = 1 - (2 * (i + 0.5)) / SPARKS;
        const a = i * 2.39996;
        const r = Math.sqrt(1 - z * z);
        position.set([Math.cos(a) * r, Math.sin(a) * r, z], k * 3);
        base.set([bx + ((s * 311) % 500) - 250, by + ((s * 173) % 500) - 250], k * 2);
        color.set([tone.r, tone.g, tone.b], k * 3);
        seed.set([s / SHELLS, (i * 0.618) % 1], k * 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("base", new BufferAttribute(base, 2));
    g.setAttribute("color", new BufferAttribute(color, 3));
    g.setAttribute("seed", new BufferAttribute(seed, 2));
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      vertexColors: true,
      uniforms: { time: { value: 0 }, size: { value: 1 }, dpr: { value: 1 } },
      vertexShader: `
        attribute vec2 base; attribute vec2 seed;
        uniform float time, size, dpr;
        varying vec3 vColor; varying float vLife;
        void main() {
          float t = fract(time / 3.4 + seed.x);
          float rise = min(1.0, t / 0.28);
          float burst = max(0.0, (t - 0.28) / 0.72);
          float spread = 1.0 - pow(1.0 - burst, 3.0);
          vec3 p = vec3(base, size * (2.2 + seed.x) * (1.0 - pow(1.0 - rise, 2.0)));
          p += position * size * 1.25 * spread * (0.85 + seed.y * 0.3);
          p.z -= burst * burst * size * 0.9;
          vLife = t < 0.28 ? 0.5 : pow(1.0 - burst, 1.4) * (0.7 + 0.3 * sin(time * 30.0 + seed.y * 40.0));
          vColor = color;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = dpr * (t < 0.28 ? 5.0 : 9.5) * (0.55 + vLife * 0.6);
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vLife;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float glow = pow(max(0.0, 1.0 - d), 2.2) * 0.75 + smoothstep(0.42, 0.12, d);
          gl_FragColor = vec4(mix(vColor * 1.25, vec3(1.0), smoothstep(0.36, 0.0, d) * 0.8), min(1.0, glow) * min(1.0, vLife * 1.5));
        }`,
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
    this.points.visible = false;
  }

  light(seconds: number, now: number) {
    this.until = Math.max(this.until, now + seconds);
  }

  update(f: Frame): boolean {
    this.points.visible = f.motion && f.time < this.until;
    if (!this.points.visible) return false;
    this.material.uniforms.time.value = f.time;
    this.material.uniforms.size.value = Math.max(160, 84 * f.mpp);
    this.material.uniforms.dpr.value = devicePixelRatio;
    return true;
  }
}

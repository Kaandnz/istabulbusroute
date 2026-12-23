/** Haritanın üstüne yağan yağmur, kar ve çöken sis. Ekran uzayında çizilir, haritayla birlikte kayar. */
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  Group,
  ShaderMaterial,
} from "three";
import type { Frame } from "./space";

export type Sky = "clear" | "rain" | "snow" | "fog";

const DROPS = 900;

function particles(vertex: string, fragment: string): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(DROPS * 4);
  // Eşit dağılan sıra (Halton): rastgeleye göre öbeklenmez.
  const halton = (i: number, base: number) => {
    let [f, r] = [1, 0];
    for (let k = i + 1; k > 0; k = Math.floor(k / base)) r += (f /= base) * (k % base);
    return r;
  };
  for (let i = 0; i < DROPS; i++) seed.set([halton(i, 2), halton(i, 3), halton(i, 5), halton(i, 7)], i * 4);
  g.setAttribute("seed", new InstancedBufferAttribute(seed, 4));
  g.instanceCount = DROPS;
  const mesh = new Mesh(
    g,
    new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        time: { value: 0 },
        amount: { value: 0 },
        night: { value: 0 },
        size: { value: [1, 1] },
        pan: { value: [0, 0] },
        wind: { value: 0 },
      },
      vertexShader: `attribute vec4 seed; uniform float time, amount, wind; uniform vec2 size, pan; varying vec2 vUv; varying float vA;\n${vertex}`,
      fragmentShader: `uniform float night; varying vec2 vUv; varying float vA;\n${fragment}`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

export class Weather {
  readonly group = new Group();
  private rain = particles(
    `void main() {
      vUv = position.xy;
      float near = 0.45 + seed.z * 0.9;                // yakın damla daha uzun ve hızlı
      vec2 at = vec2(seed.x + pan.x * near, seed.y + pan.y * near - time * (1.25 + near * 0.8));
      at.x += at.y * (0.12 + wind * 0.18);
      at = fract(at) * 1.16 - 0.08;
      vec2 px = vec2(0.75 * near, (11.0 + 13.0 * near));
      vec2 offset = vec2(position.x * px.x + position.y * px.y * (0.12 + wind * 0.18), position.y * px.y);
      gl_Position = vec4((at + offset / size) * 2.0 - 1.0, 0.0, 1.0);
      vA = step(seed.w, amount) * (0.25 + 0.4 * seed.z);
    }`,
    `void main() {
      vec3 c = mix(vec3(0.24, 0.42, 0.54), vec3(0.68, 0.84, 0.95), night);
      gl_FragColor = vec4(c, vA * smoothstep(-1.0, 0.7, vUv.y) * (1.0 - abs(vUv.x)) * mix(1.25, 0.95, night));
    }`,
  );
  private snow = particles(
    `void main() {
      vUv = position.xy;
      float near = 0.35 + seed.z;
      float sway = sin(time * (0.5 + seed.w) + seed.x * 40.0) * 0.012;
      vec2 at = vec2(seed.x + pan.x * near + sway + time * (0.01 + wind * 0.05), seed.y + pan.y * near - time * (0.035 + near * 0.05));
      at = fract(at) * 1.1 - 0.05;
      float r = 1.3 + near * near * 2.5;
      gl_Position = vec4((at + position.xy * r / size) * 2.0 - 1.0, 0.0, 1.0);
      vA = step(seed.w, amount) * (0.55 + 0.45 * seed.z);
    }`,
    `void main() {
      float d = length(vUv);
      vec3 c = mix(vec3(1.0), vec3(0.92, 0.96, 1.0), night);
      float rim = (1.0 - night) * smoothstep(0.45, 0.95, d) * 0.45;   // beyaz zeminde görünsün
      gl_FragColor = vec4(mix(c, vec3(0.45, 0.58, 0.66), rim), vA * smoothstep(1.0, 0.55, d));
    }`,
  );
  private fog: Mesh<PlaneGeometry, ShaderMaterial>;
  private level = { rain: 0, snow: 0, fog: 0 };

  constructor() {
    this.fog = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: { time: { value: 0 }, amount: { value: 0 }, night: { value: 0 }, pan: { value: [0, 0] }, tilt: { value: 0 }, aspect: { value: 1 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: `
          varying vec2 vUv; uniform float time, amount, night, tilt, aspect; uniform vec2 pan;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
          float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
          void main() {
            vec2 p = (vUv + pan) * vec2(aspect, 1.0) * 2.6 + vec2(time * 0.03, time * 0.008);
            float n = noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3) * 0.15;
            float far = mix(0.62, smoothstep(0.1, 1.0, vUv.y), tilt);
            float a = amount * smoothstep(0.22, 0.85, n * 0.75 + far * 0.42) * 0.74;
            gl_FragColor = vec4(mix(vec3(0.93, 0.95, 0.96), vec3(0.2, 0.26, 0.31), night), a);
          }`,
      }),
    );
    this.fog.frustumCulled = false;
    this.fog.renderOrder = 19;
    this.group.add(this.fog, this.rain, this.snow);
  }

  /** @returns canlandırma sürüyor mu */
  update(f: Frame, dt: number, sky: Sky, strength: number, wind: number, width: number, height: number): boolean {
    const ease = f.motion ? 1 - Math.exp(-dt * 1.6) : 1;
    const go = (key: "rain" | "snow" | "fog", to: number) => {
      const next = this.level[key] + (to - this.level[key]) * ease;
      this.level[key] = Math.abs(next - to) < 0.004 ? to : next;
      return this.level[key];
    };
    // Az harekette yağış çizilmez; sis ve tutan kar kalır.
    const rain = go("rain", sky === "rain" && f.motion ? strength : 0);
    const snow = go("snow", sky === "snow" && f.motion ? strength : 0);
    const fog = go("fog", sky === "fog" ? strength : sky === "clear" ? 0 : 0.16);
    const pan = [f.center[0] / (f.mpp * width), f.center[1] / (f.mpp * height)].map((v) => v % 1000);
    for (const [mesh, amount] of [[this.rain, rain], [this.snow, snow]] as const) {
      mesh.visible = amount > 0;
      const u = mesh.material.uniforms;
      u.time.value = f.time % 3600;
      u.amount.value = amount;
      u.night.value = f.night;
      u.size.value = [width, height];
      u.pan.value = [-pan[0], -pan[1]];
      u.wind.value = wind;
    }
    this.fog.visible = fog > 0.01;
    const u = this.fog.material.uniforms;
    u.time.value = f.motion ? f.time % 3600 : 0;
    u.amount.value = fog;
    u.night.value = f.night;
    u.pan.value = pan;
    u.tilt.value = Math.min(1, f.pitch / 50);
    u.aspect.value = width / height;
    return f.motion && (rain > 0 || snow > 0 || fog > 0.01);
  }

  /** Karın ne kadar tuttuğu; zemin rengi de buna göre ağarır. */
  get settled() {
    return this.level.snow;
  }
}

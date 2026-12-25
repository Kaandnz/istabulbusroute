/**
 * Arazi: yol, fizik ve trafik düz zeminde hesaplanır; yükseklik yalnız çizerken eklenir. Bu yüzden her şey aynı
 * yüzeye oturur. Araba eğimi ayrıca hisseder. Izgaralar `pipeline/hills.py` ile hazırlanır.
 */
import type { Material } from "three";
import { DECKS } from "./decks.ts";

/** Dosyadaki göz sayısı (kenar başına) ve sıklaştırma: arazi köşeli değil, akıcı olur. */
const CELLS = 64;
const FINE = 4;
/** Pencere üç karo enindedir. */
const SPAN = 3;
export const SIDE = CELLS * SPAN * FINE + 1;
const ZOOM = 13;

export interface World {
  /** Mercator başlangıcı ve bir metrenin karşılığı; sahnenin sıfırı. */
  origin: { x: number; y: number; unit: number };
  base: [number, number];
}

/** Dört komşudan yumuşak geçiş (B-spline): basamak ve kırık yapmaz. */
const weights = Array.from({ length: FINE }, (_, i) => {
  const t = i / FINE;
  return [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
});

/** Kaba ızgarayı sıklaştırır; `n` göz, sonuç `n * FINE + 1` kenarlı. */
export function refine(coarse: Float32Array, n: number): Float32Array {
  const [w, m] = [n + 1, n * FINE + 1];
  const half = new Float32Array(m * w);
  const at = (i: number) => Math.min(n, Math.max(0, i));
  for (let y = 0; y < w; y++)
    for (let x = 0; x < m; x++) {
      const [i, k] = [Math.floor(x / FINE), weights[x % FINE]];
      half[y * m + x] = k[0] * coarse[y * w + at(i - 1)] + k[1] * coarse[y * w + i] + k[2] * coarse[y * w + at(i + 1)] + k[3] * coarse[y * w + at(i + 2)];
    }
  const out = new Float32Array(m * m);
  for (let y = 0; y < m; y++) {
    const [i, k] = [Math.floor(y / FINE), weights[y % FINE]];
    const [a, b, c, d] = [at(i - 1) * m, i * m, at(i + 1) * m, at(i + 2) * m];
    for (let x = 0; x < m; x++) out[y * m + x] = k[0] * half[a + x] + k[1] * half[b + x] + k[2] * half[c + x] + k[3] * half[d + x];
  }
  return out;
}

/** Büyük köprülerin ayağı ve rampası düz zeminde durur; arazi onlardan uzaklaştıkça yükselir. */
export function calm(x: number, y: number): number {
  let share = 1;
  for (const d of DECKS) {
    const a = (d.turn * Math.PI) / 180;
    const [dx, dy] = [x - d.x, y - d.y];
    const along = Math.max(0, Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - d.flat - d.ramp);
    const far = Math.hypot(along, dy * Math.cos(a) - dx * Math.sin(a));
    const [from, to] = d.height > 20 ? [170, 620] : [60, 260];
    const k = Math.min(1, Math.max(0, (far - from) / (to - from)));
    share = Math.min(share, k * k * (3 - 2 * k));
  }
  return share;
}

export class Hills {
  /** Pencerenin yükseklikleri; kuzeyden güneye, batıdan doğuya. */
  readonly data = new Float32Array(SIDE * SIDE);
  /** Kuzeybatı köşe (yerel metre) ve bir gözün boyu. */
  readonly box = { x: 0, y: 0, cell: 1 };
  /** Pencere değişti: doku yeniden yollanmalı. */
  onChange = () => {};
  private center = "";
  private asking = "";
  private files = new Map<string, Promise<Int16Array | null>>();
  private world: World;
  private home: string;
  private tile: number;

  constructor(world: World, home: string) {
    this.world = world;
    this.home = home;
    this.tile = 1 / 2 ** ZOOM / world.origin.unit;
    this.box.cell = this.tile / CELLS / FINE;
  }

  private file(key: string): Promise<Int16Array | null> {
    const known = this.files.get(key);
    if (known) return known;
    const made = fetch(`${this.home}arazi/${key}.bin`, { signal: AbortSignal.timeout(12000) })
      // Deniz ve dümdüz yer için dosya yoktur.
      .then(async (r) => (r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? new Int16Array(await r.arrayBuffer()) : null))
      .catch(() => {
        this.files.delete(key);
        return null;
      });
    this.files.set(key, made);
    return made;
  }

  /** Aracın olduğu karonun çevresini hazırlar. @returns o yer hazır mı */
  near(x: number, y: number): boolean {
    const { origin, base } = this.world;
    const n = 2 ** ZOOM;
    const [tx, ty] = [Math.floor((origin.x + (x + base[0]) * origin.unit) * n), Math.floor((origin.y - (y + base[1]) * origin.unit) * n)];
    const key = `${tx}-${ty}`;
    if (key !== this.center && key !== this.asking) {
      this.asking = key;
      const parts = Array.from({ length: SPAN * SPAN }, (_, i) => this.file(`${tx - 1 + (i % SPAN)}-${ty - 1 + Math.floor(i / SPAN)}`));
      void Promise.all(parts).then((made) => key === this.asking && this.weave(key, tx - 1, ty - 1, made));
    }
    return key === this.center;
  }

  private weave(key: string, tx: number, ty: number, parts: (Int16Array | null)[]) {
    const n = CELLS * SPAN;
    const coarse = new Float32Array((n + 1) ** 2);
    parts.forEach((part, i) => {
      if (!part) return;
      const [ox, oy] = [(i % SPAN) * CELLS, Math.floor(i / SPAN) * CELLS];
      for (let v = 0; v <= CELLS; v++) for (let h = 0; h <= CELLS; h++) coarse[(oy + v) * (n + 1) + ox + h] = part[v * (CELLS + 1) + h] / 10;
    });
    const { origin, base } = this.world;
    const scale = 2 ** ZOOM;
    this.box.x = (tx / scale - origin.x) / origin.unit - base[0];
    this.box.y = (origin.y - ty / scale) / origin.unit - base[1];
    const step = this.tile / CELLS;
    for (let v = 0; v <= n; v++)
      for (let h = 0; h <= n; h++) {
        const i = v * (n + 1) + h;
        if (coarse[i]) coarse[i] *= calm(this.box.x + h * step + base[0], this.box.y - v * step + base[1]);
      }
    this.data.set(refine(coarse, n));
    this.center = key;
    this.asking = "";
    this.onChange();
  }

  /** Bu noktada arazinin yüksekliği; gölgelendiricideki `hill` ile aynı. */
  at(x: number, y: number): number {
    const { box, data } = this;
    const u = Math.min(SIDE - 1.001, Math.max(0, (x - box.x) / box.cell));
    const v = Math.min(SIDE - 1.001, Math.max(0, (box.y - y) / box.cell));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [p, q] = [u - i, v - j];
    const k = j * SIDE + i;
    return (data[k] * (1 - p) + data[k + 1] * p) * (1 - q) + (data[k + SIDE] * (1 - p) + data[k + SIDE + 1] * p) * q;
  }
  /** Eğim: doğuya ve kuzeye bir metrede kaç metre çıkılır. */
  slope(x: number, y: number): [number, number] {
    const r = 3;
    return [(this.at(x + r, y) - this.at(x - r, y)) / (2 * r), (this.at(x, y + r) - this.at(x, y - r)) / (2 * r)];
  }
}

const HILL = `
uniform highp sampler2D uHills; uniform vec4 uHillBox;
float hill(vec2 p) {
  vec2 q = clamp(vec2(p.x - uHillBox.x, uHillBox.y - p.y) / uHillBox.z, 0.0, uHillBox.w - 1.001);
  ivec2 i = ivec2(q); vec2 f = q - vec2(i);
  float a = texelFetch(uHills, i, 0).r, b = texelFetch(uHills, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uHills, i + ivec2(0, 1), 0).r, d = texelFetch(uHills, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec4 seen(vec4 w) { return vec4(mat3(viewMatrix) * (w.xyz - cameraPosition), 1.0); }
`;
/**
 * Köşe gölgelendiricisini araziye oturtur. `root`: dik duran şeyin bastığı yer; verilmezse her köşe kendi yerinde.
 * Köşe önce kameradan çıkarılır, sonra döndürülür: başlangıçtan kilometrelerce uzakta sayılar büyüyünce görüntü titremez.
 */
export function onHills(shader: string, root = "world.xy"): string {
  return (
    HILL +
    shader
      .replace(/viewMatrix \* world;/g, `seen(world + vec4(0.0, 0.0, hill(${root}), 0.0));`)
      .replace(/viewMatrix \* vec4\(world\.xy \+ uShift \* ([^,]+), 0\.0, 1\.0\);/g, "seen(vec4(world.xy + uShift * $1, hill(world.xy + uShift * $1) + 0.16, 1.0));") // gölge yükselen kaldırımın da üstüne düşer
      .replace("viewMatrix * place * vec4(position, 1.0);", "seen(place * vec4(position, 1.0) + vec4(0.0, 0.0, hill((place * vec4(position, 1.0)).xy), 0.0));")
      .replace("modelViewMatrix * vec4(position, 1.0);", "seen(modelMatrix * vec4(position, 1.0) + vec4(0.0, 0.0, hill((modelMatrix * vec4(position, 1.0)).xy), 0.0));")
  );
}
/** Three.js'in kendi malzemeleri için: nesne bastığı yerin yüksekliğine kalkar. */
const HILL_PROJECT = `
vec4 mvPosition = vec4(transformed, 1.0);
vec2 hillRoot = modelMatrix[3].xy;
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  hillRoot = (modelMatrix * instanceMatrix)[3].xy;
#endif
mvPosition = modelMatrix * mvPosition;
mvPosition.z += hill(hillRoot);
mvPosition = seen(mvPosition);
gl_Position = projectionMatrix * mvPosition;`;

/** Three.js'in kendi malzemesini araziye oturtur. */
export function hilly<T extends Material>(m: T, share: Record<string, { value: unknown }>): T {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.uniforms.uHills = share.uHills;
    shader.uniforms.uHillBox = share.uHillBox;
    shader.vertexShader = HILL + shader.vertexShader.replace("#include <project_vertex>", HILL_PROJECT);
  };
  m.customProgramCacheKey = () => "arazi";
  return m;
}

/**
 * Arabanın içinin yüzeyleri: yumuşak plastik, deri, kumaş, ahşap, parlak siyah ve ön cam.
 * Işık içeri yalnız camlardan girer: güneş lekesi araba döndükçe göğsün ve koltukların üstünde gezer.
 */
import { DoubleSide, Matrix4, ShaderMaterial, Vector3, Vector4 } from "three";
import { onHills } from "./hills";
import { LIT } from "./shaders";

/** `cars.ts`teki türlerin devamı; dışarıda kullanılmaz. */
export const PAD = 20, LEATHER = 21, CLOTH = 22, LINING = 23, WOOD = 24, GLOSS = 25; // prettier-ignore

const VERTEX = onHills(`
attribute vec3 color; attribute float aKind; uniform vec3 uPaint;
varying vec3 vNormal, vWorld, vColor, vAt; varying float vKind;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz; vNormal = mat3(modelMatrix) * normal; vAt = position; vKind = aKind;
  vColor = abs(aKind - 1.0) < 0.5 ? color * uPaint : color;
  gl_Position = projectionMatrix * viewMatrix * world;
}`);
const FRAGMENT = `
varying vec3 vNormal, vWorld, vColor, vAt; varying float vKind; ${LIT}
uniform mat4 uBody; uniform vec4 uFront, uBack; uniform vec3 uDial, uDialColor; uniform float uFine, uGlassRoof;

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** Kabindeki noktadan \`d\` yönüne bakınca cam mı görünür: 1 cam, 0 saç ya da döşeme. */
float through(vec3 p, vec3 d) {
  float tall = uFront.w - uFront.z, up = p.z - uFront.z;
  float ahead = (uFront.x - uFront.y) / tall, behind = (uBack.x - uBack.y) / tall, lean = (uBack.z - uBack.w) / tall;
  float t = 9.0, k = d.x + ahead * d.z;
  if (k > 1e-4) t = min(t, max(0.0, uFront.x - ahead * up - p.x) / k);
  k = behind * d.z - d.x;
  if (k > 1e-4) t = min(t, max(0.0, p.x - uBack.y - behind * up) / k);
  float e = d.y < 0.0 ? -1.0 : 1.0;
  k = e * d.y + lean * d.z;
  if (k > 1e-4) t = min(t, max(0.0, uBack.z - lean * up - e * p.y) / k);
  float z = p.z + d.z * t;
  float open = smoothstep(uFront.z - 0.01, uFront.z + 0.03, z) * (1.0 - smoothstep(uFront.w - 0.06, uFront.w - 0.02, z));
  return max(open, uGlassRoof * 0.5 * step(uFront.w - 0.02, z));
}
void main() {
  bool pad = abs(vKind - 20.0) < 0.5, leather = abs(vKind - 21.0) < 0.5, cloth = abs(vKind - 22.0) < 0.5, lining = abs(vKind - 23.0) < 0.5;
  bool wood = abs(vKind - 24.0) < 0.5, gloss = abs(vKind - 25.0) < 0.5, chrome = abs(vKind - 7.0) < 0.5, paint = abs(vKind - 1.0) < 0.5;
  vec3 n = normalize(vNormal), v = normalize(uEye - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  vec3 base = vColor;
  // Doku ancak ekranda seçilecek kadar yakındayken görünür; uzakta kıpırdamaz.
  float pixel = length(fwidth(vAt));
  if (pad || leather) {
    float fine = pad ? 620.0 : 430.0, keep = 1.0 - smoothstep(0.25, 0.95, pixel * fine);
    if (keep > 0.01) {
      vec3 q = vAt * fine;
      float h = noise(q);
      base *= 1.0 + (h - 0.5) * keep * (pad ? 0.16 : 0.2);
      if (uFine > 0.5) {
        vec3 g = vec3(noise(q + vec3(0.4, 0, 0)), noise(q + vec3(0, 0.4, 0)), noise(q + vec3(0, 0, 0.4))) - h;
        n = normalize(n - (g - dot(g, n) * n) * keep * (pad ? 0.55 : 0.75));
      }
    }
    base *= 0.94 + 0.12 * noise(vAt * 9.0);
  } else if (cloth) {
    float keep = 1.0 - smoothstep(0.3, 1.1, pixel * 260.0);
    vec3 w = sin(vAt * 1500.0);
    base *= 1.0 + keep * 0.16 * (w.x * w.y + w.y * w.z + w.z * w.x) * 0.6;
    base *= 0.9 + 0.2 * noise(vAt * 130.0);
  } else if (lining) base *= 0.95 + 0.1 * noise(vAt * 260.0) * (1.0 - smoothstep(0.3, 1.0, pixel * 260.0));
  else if (wood) {
    // Damar şeridin boyunca akar: göğüste enine, kapıda boyuna
    vec3 q = abs(vNormal.z) < 0.7 && abs((mat3(uBody) * normalize(vNormal)).y) > 0.75 ? vAt.yxz : vAt;
    float wave = noise(vec3(q.x * 26.0, q.y * 4.5, q.z * 44.0)) * 0.65 + noise(vec3(q.x * 70.0, q.y * 13.0, q.z * 120.0)) * 0.35;
    float line = sin((q.z + q.x) * 300.0 + wave * 24.0);
    base *= 0.66 + 0.5 * wave + 0.1 * line * (1.0 - smoothstep(0.4, 1.4, pixel * 60.0)) + 0.12 * noise(vec3(q.x * 700.0, q.y * 26.0, q.z * 700.0));
  }
  mat3 turn = mat3(uBody);
  vec3 p = (uBody * vec4(vWorld, 1.0)).xyz, m = turn * n, r = reflect(-v, n), rb = turn * r;
  float graze = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  // Göğün ışığı ön camdan ve iki yandan dolar
  vec3 F = vec3(0.8, 0.0, 0.6), L = vec3(0.12, 0.9, 0.42), R = vec3(0.12, -0.9, 0.42);
  float sky = 0.46 * through(p, F) * max(0.0, dot(m, F) * 0.7 + 0.3) + 0.32 * through(p, L) * max(0.0, dot(m, L) * 0.7 + 0.3) + 0.32 * through(p, R) * max(0.0, dot(m, R) * 0.7 + 0.3);
  float deep = smoothstep(uFront.z - 0.62, uFront.z, p.z);
  vec3 light = uAmbient * (0.16 + 0.24 * deep + 1.25 * sky);
  light += uSunColor * (through(p, turn * uSun) * max(dot(n, uSun), 0.0) * 0.72 + 0.05 * max(uSun.z, 0.0) * deep);
  if (lining) light += uAmbient * 0.2 + uSunColor * max(uSun.z, 0.0) * 0.1 * max(0.0, -m.z + 0.3);
  // Gece: göstergelerin vurduğu ışık ve camdan giren sokak lambası
  vec3 to = uDial - p;
  float near = 1.0 / (1.0 + dot(to, to) * 38.0);
  light += uNight * uDialColor * near * max(0.0, dot(m, normalize(to)) * 0.6 + 0.4) * 1.05;
  light += vec3(1.0, 0.62, 0.3) * uNight * (0.07 + uLit * 0.42 * through(p, vec3(0.62, 0.35, 0.7)) * max(0.0, dot(m, vec3(0.62, 0.35, 0.7)) * 0.7 + 0.3));
  vec3 color = base * light;
  // Parlak yüzeyde camın kendisi yansır
  float seen = through(p, rb);
  vec3 room = uAmbient * 0.1 + uNight * uDialColor * 0.04;
  vec3 view = mix(room, mix(uHorizon, uZenith, clamp(r.z * 1.3, 0.0, 1.0)), seen);
  float spark = max(dot(r, uSun), 0.0) * seen * (1.0 - uNight);
  if (paint) color = mix(color, view, 0.06 + 0.45 * graze) + uSunColor * pow(spark, 160.0) * 0.7;
  else if (chrome) color = view * mix(vec3(1.0), vColor, 0.4) * 0.92 + base * light * 0.22 + uSunColor * pow(spark, 90.0);
  else if (gloss) color += view * (0.05 + 0.6 * graze) + uSunColor * pow(spark, 220.0) * 0.8;
  else if (wood) color += view * (0.06 + 0.5 * graze) + uSunColor * pow(spark, 140.0) * 0.6;
  else if (leather) color += view * (0.022 + 0.2 * graze) + uSunColor * pow(spark, 22.0) * 0.1;
  else if (pad) color += view * (0.012 + 0.12 * graze) + uSunColor * pow(spark, 12.0) * 0.045;
  else if (abs(vKind - 6.0) < 0.5) color = mix(color, vColor * 1.05, max(uNight, 0.12));
  else if (abs(vKind - 5.0) < 0.5) color = mix(color, vColor, uNight);
  else if (!cloth && !lining) color += view * (0.02 + 0.22 * graze) + uSunColor * pow(spark, 40.0) * 0.08;
  gl_FragColor = vec4(color, 1.0);
}`;

/** Ön cam: üstte renkli bant, güneşe karşı parlama; yağmurda damlalar ve sileceğin sildiği yer. */
const GLASS_VERTEX = onHills(`varying vec2 vUv; varying vec3 vWorld; void main() { vUv = uv; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`);
const GLASS_FRAGMENT = `
varying vec2 vUv; varying vec3 vWorld; ${LIT}
uniform vec4 uPivots; uniform vec3 uArm; uniform float uTall;
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
/** Silecek buradan geçeli kaç saniye oldu. */
float since(vec2 at) {
  float best = 30.0;
  for (int i = 0; i < 2; i++) {
    vec2 d = at - (i == 0 ? uPivots.xy : uPivots.zw);
    float far = length(d), share = atan(d.y, d.x) / uArm.y;
    if (far < uArm.x * 0.16 || far > uArm.x || share < 0.0 || share > 1.0) continue;
    float up = acos(1.0 - 2.0 * share) / 6.28319 * uArm.z, now = mod(uTime, uArm.z);
    best = min(best, min(mod(now - up, uArm.z), mod(now + up, uArm.z)));
  }
  return best;
}
void drops(float cell, float most, float age, inout vec3 color, inout float alpha) {
  vec2 id = floor(vUv / cell), luck = hash2(id + cell * 977.0);
  vec2 d = vUv - (id + 0.25 + 0.5 * luck) * cell;
  float grown = smoothstep(luck.x * 1.5, luck.x * 1.5 + 0.35, age) * step(luck.y, 0.35 + 0.5 * uWet);
  float size = most * (0.45 + 0.55 * hash2(id + 7.0).x) * grown;
  if (size < most * 0.1) return;
  vec2 q = d / size / vec2(1.0, 1.18);
  float in_ = 1.0 - smoothstep(0.8, 1.0, length(q));
  // Damla, arkasını baş aşağı gösterir: üstü yer, altı gök
  vec3 lens = mix(uHorizon * 1.05, uAmbient * 0.28, smoothstep(-0.55, 0.75, q.y)) + vec3(1.0, 0.7, 0.4) * uNight * uLit * 0.35 * smoothstep(0.3, -0.7, q.y);
  lens += vec3(0.5) * smoothstep(0.35, 0.0, length(q - vec2(-0.3, 0.42))) * (1.0 - uNight * 0.6);
  color = mix(color, lens, in_);
  alpha = mix(alpha, 0.72, in_);
}
void main() {
  vec3 look = normalize(vWorld - uEye);
  float high = vUv.y / uTall;
  float band = smoothstep(0.84, 1.0, high) * 0.5;
  float glare = pow(max(dot(look, uSun), 0.0), 9.0) * (1.0 - uNight) * 0.3;
  float dash = (1.0 - smoothstep(0.0, 0.45, high)) * 0.045;
  float alpha = max(band, max(glare, dash));
  vec3 color = (vec3(0.07, 0.15, 0.18) * (uAmbient + uSunColor * 0.2) * band + uSunColor * glare + uHorizon * dash) / max(0.001, band + glare + dash);
  if (uWet > 0.15) {
    float age = since(vUv);
    drops(0.021, 0.0052, age, color, alpha);
    drops(0.0098, 0.0024, age * 0.8, color, alpha);
  }
  gl_FragColor = vec4(color, alpha);
}`;

type Uniforms = Record<string, { value: unknown }>;
/** Kabinin camlarını tarif eden ölçüler. */
export interface Opening { a: number; b: number; c: number; d: number; waist: number; top: number; belt: number; ridge: number } // prettier-ignore

export class Upholstery {
  readonly cloth: ShaderMaterial;
  readonly glass: ShaderMaterial;
  private body = new Matrix4();

  constructor(room: Opening, share: Uniforms, paint: { value: unknown }, dial: Vector3, glow: Vector3, fine: boolean, glassRoof: boolean) {
    const { a, b, c, d, waist, top, belt, ridge } = room;
    this.cloth = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: DoubleSide, transparent: true, // yağmurun üstüne çizilsin diye saydamlarla sıralanır
      uniforms: {
        ...share, uPaint: paint, uBody: { value: this.body }, uFront: { value: new Vector4(a, b, belt, ridge) }, uBack: { value: new Vector4(c, d, waist, top) },
        uDial: { value: dial }, uDialColor: { value: glow }, uFine: { value: fine ? 1 : 0 }, uGlassRoof: { value: glassRoof ? 1 : 0 },
      },
    }); // prettier-ignore
    this.glass = new ShaderMaterial({
      vertexShader: GLASS_VERTEX, fragmentShader: GLASS_FRAGMENT, side: DoubleSide, transparent: true, depthWrite: false,
      uniforms: { ...share, uPivots: { value: new Vector4() }, uArm: { value: new Vector3(0.5, 1.8, 1.5) }, uTall: { value: 1 } },
    }); // prettier-ignore
  }
  /** Gövdenin dünyadaki yeri değişince. */
  follow(world: Matrix4) {
    this.body.copy(world).invert();
  }
  dispose() {
    this.cloth.dispose();
    this.glass.dispose();
  }
}

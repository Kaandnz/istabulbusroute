/** Bordür, kaldırım, refüj ve bariyerin gölgelendiricisi. Işık, pus, far, kar ve yağmur yolunkiyle aynıdır. */
import { NOISE } from "../alive/city/shaders";
import { EDGE, STONE } from "./edges";
import { AIR, FLOOR_LIGHT, LIT } from "./shaders";

/** Desen metreyle çizilir: `vUp` yerin üstündeki boydur, tepe yüksekliğinden etkilenmez. */
export const EDGE_VERTEX = `
attribute vec4 aEdge; attribute vec4 aFace;
varying vec4 vEdge; varying vec4 vFace; varying vec3 vWorld; varying float vUp;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vEdge = aEdge; vFace = vec4(aFace.xyz, aFace.w * 8.0); vUp = position.z; vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const EDGE_FRAGMENT = `
varying vec4 vEdge; varying vec4 vFace; varying vec3 vWorld; varying float vUp; ${LIT}
${NOISE}${AIR}${FLOOR_LIGHT}
float seam(float d, float wide, float w) { return (1.0 - smoothstep(wide - w * 0.5, wide + w * 0.8, d)) * min(1.0, wide * 2.6 / max(w, 0.0001)); }
// Kilit parke, karo ve andezit döşeme
vec3 paving(float style, vec2 at, float w, float fine) {
  float patches = vnoise(at * 0.21) - 0.5;
  if (style < 0.5) {
    // 20x10 kilit parke, şaşırtmalı; arada kırmızı taşlar
    vec2 q = at / vec2(0.2, 0.1);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 e = (0.5 - abs(fract(q) - 0.5)) * vec2(0.2, 0.1);
    float roll = hash21(floor(q));
    vec3 c = mix(vec3(0.56, 0.55, 0.53), vec3(0.60, 0.43, 0.37), step(0.62, vnoise(floor(at / 3.0) * 0.7 + 3.0)) * 0.7);
    return c * (0.98 + patches * 0.22 + (roll - 0.5) * 0.2 * fine) * (1.0 - 0.42 * seam(min(e.x, e.y), 0.006, w));
  }
  if (style < 1.5) {
    // 40x40 beton karo; bazısı yenilenmiş, bazısı oynamış
    vec2 q = at / 0.4;
    vec2 e = (0.5 - abs(fract(q) - 0.5)) * 0.4;
    float roll = hash21(floor(q));
    float rib = 0.5 + 0.5 * sin((mod(floor(q.x) + floor(q.y), 2.0) < 0.5 ? at.x : at.y) * 98.0);
    vec3 c = mix(vec3(0.635, 0.61, 0.565), vec3(0.55, 0.545, 0.53), step(0.8, roll));
    return c * (0.98 + patches * 0.2 + (fract(roll * 7.0) - 0.5) * 0.13 * fine - rib * 0.05 * (1.0 - smoothstep(0.004, 0.02, w))) * (1.0 - 0.5 * seam(min(e.x, e.y), 0.007, w));
  }
  // 60x30 andezit: gri, sarımtırak damarlı
  vec2 q = at / vec2(0.6, 0.3);
  q.x += 0.37 * mod(floor(q.y), 3.0);
  vec2 e = (0.5 - abs(fract(q) - 0.5)) * vec2(0.6, 0.3);
  float roll = hash21(floor(q));
  vec3 c = mix(vec3(0.60, 0.602, 0.602), vec3(0.635, 0.61, 0.57), fract(roll * 5.0) * 0.6);
  return c * (0.98 + patches * 0.16 + (roll - 0.5) * 0.17 * fine) * (1.0 - 0.46 * seam(min(e.x, e.y), 0.006, w));
}
void main() {
  float along = vEdge.x, d = vEdge.y, kind = floor(vEdge.z + 0.5), mouth = vEdge.w, rest = vFace.w;
  vec3 n = normalize(vFace.xyz);
  if (kind > ${EDGE.concrete}.0 - 0.5 && kind < ${EDGE.steel}.5 && !gl_FrontFacing) n = dot(n, uEye - vWorld) < 0.0 ? -n : n;
  vec2 at = vWorld.xy;
  float w = max(fwidth(at.x), fwidth(at.y)), wa = fwidth(along), wd = fwidth(d), wz = fwidth(vUp);
  float fine = 1.0 - smoothstep(0.03, 0.16, w), close = 1.0 - smoothstep(0.006, 0.04, w);
  float up = step(0.5, n.z), gloss = 0.3;
  vec3 base;

  if (kind > ${EDGE.steel}.5) {
    // Ağaç dibi: taş çerçeve, toprak, birkaç ot
    float e = max(abs(along), abs(d));
    vec3 soil = vec3(0.36, 0.29, 0.22) * (0.75 + 0.5 * vnoise(at * 9.0));
    soil = mix(soil, vec3(0.36, 0.44, 0.22), smoothstep(0.55, 0.75, vnoise(at * 5.0 + 3.0)) * 0.7);
    base = mix(soil, vec3(0.55, 0.545, 0.53), smoothstep(0.82 - w, 0.82 + w, e));
    base *= 1.0 - 0.45 * seam(abs(e - 0.82), 0.02, w);
  } else if (kind > ${EDGE.concrete}.5) {
    // Galvaniz W profil ray ve dikmesi: çukuru koyu, sırtı parlak
    float wave = 0.5 + 0.5 * cos(d * 12.566);
    base = vec3(0.60, 0.62, 0.63) * (0.62 + 0.42 * wave) * (0.92 + 0.14 * vnoise(vec2(along * 0.6, d * 3.0)));
    base = mix(base, vec3(0.42, 0.30, 0.22), smoothstep(0.7, 0.9, vnoise(vec2(along * 0.35, d * 2.0 + 9.0))) * 0.4);
    base *= 1.0 - 0.4 * seam(abs(fract(along / 4.0) - 0.5) * 4.0, 0.012, wa);
    // Kedigözü: her dikmede bir
    float eye = step(abs(fract(along / 8.0) - 0.5) * 8.0, 0.06) * step(abs(d - 0.5), 0.16);
    base = mix(base, vec3(0.95, 0.62, 0.12), eye * (1.0 - smoothstep(0.05, 0.3, wa)));
    gloss = 0.8;
  } else if (kind > ${EDGE.grass}.5) {
    // Beton orta bariyer: ek yerleri, lastik izi, is
    base = vec3(0.64, 0.635, 0.61) * (0.88 + 0.2 * vnoise(vec2(along * 0.5, vUp * 3.0)) + 0.1 * (vnoise(vec2(along * 11.0, vUp * 13.0)) - 0.5) * fine);
    base *= 1.0 - 0.5 * seam(abs(fract(along / 3.0) - 0.5) * 3.0, 0.02, wa);
    base *= 1.0 - 0.4 * smoothstep(0.5, 0.05, vUp) * (0.6 + 0.5 * vnoise(vec2(along * 0.8, vUp * 9.0)));
  } else {
    // Bir metrelik bordür taşı; her birinin tonu ayrı, bazısı kırık
    float block = floor(along), joint = seam(0.5 - abs(fract(along) - 0.5), 0.008, wa);
    float roll = hash21(vec2(block, floor(vEdge.z) + 5.0));
    vec3 stone = mix(vec3(0.74, 0.735, 0.715), vec3(0.65, 0.655, 0.655), roll);
    stone *= 0.96 + 0.12 * (vnoise(at * 2.3 + block) - 0.5) + 0.2 * (hash21(floor(vec2(along * 70.0, (d + vUp) * 70.0))) - 0.5) * close;
    // Kavşak ağzında bordür sarı siyah boyanır; lastik değdikçe dökülür.
    float painted = 1.0 - smoothstep(8.7, 9.3, mouth);
    float worn = smoothstep(0.36, 0.62, vnoise(vec2(along * 3.1, (d + vUp) * 14.0)) * 0.65 + vnoise(at * 1.1) * 0.35);
    vec3 coat = mix(vec3(0.15, 0.15, 0.155), vec3(0.83, 0.64, 0.13), step(0.5, fract(block * 0.5 + 0.01)));
    stone = mix(stone, coat, painted * (0.35 + 0.6 * worn));
    stone *= 1.0 - 0.45 * joint;
    if (up < 0.5) {
      // Yüz: dibinde toz ve çamur, ortasında lastik karası, tepesinde aşınmış pah
      float grime = vnoise(vec2(along * 1.7, 2.0)) * 0.6 + vnoise(vec2(along * 7.0, vUp * 30.0)) * 0.4;
      base = mix(stone, vec3(0.30, 0.275, 0.24), smoothstep(0.075, 0.0, vUp) * (0.45 + 0.5 * grime));
      base *= 1.0 - 0.5 * smoothstep(0.52, 0.78, vnoise(vec2(along * 0.45, vUp * 6.0 + 4.0))) * smoothstep(0.02, 0.05, vUp) * smoothstep(0.125, 0.09, vUp);
      base *= 0.8 + 0.25 * smoothstep(0.0, 0.1, vUp);
      base = mix(base, base * 1.22, smoothstep(0.105, 0.125, vUp) * (1.0 - smoothstep(0.004, 0.03, wz)));
    } else {
      float inside = smoothstep(${STONE} - wd * 0.6, ${STONE} + wd * 0.6, d);
      vec3 ground;
      if (kind > ${EDGE.median}.5) {
        // Refüjün çimi: basılmış yerde toprak görünür
        float blades = vnoise(at * 19.0) * fine + 0.5 * (1.0 - fine);
        ground = mix(vec3(0.42, 0.54, 0.29), vec3(0.54, 0.61, 0.35), vnoise(at * 0.09)) * (0.76 + 0.42 * blades);
        ground = mix(ground, vec3(0.46, 0.39, 0.29) * (0.85 + 0.3 * vnoise(at * 7.0)), smoothstep(0.6, 0.95, vnoise(at * 0.6 + 11.0) * 0.7 + vnoise(at * 3.7) * 0.3) * 0.55 + 0.35 * smoothstep(0.45, ${STONE}, d));
      } else {
        float style = mod(kind, 4.0);
        ground = kind > ${EDGE.median}.0 - 0.5 ? paving(0.0, at, w, fine) * vec3(0.94, 0.95, 0.97) : paving(style, at, w, fine);
        if (kind > ${EDGE.guide}.0 - 0.5 && kind < ${EDGE.median}.0 - 0.5) {
          // Görme engelli yolu: sarı kabartma
          float strip = smoothstep(0.2 + wd, 0.2 - wd, abs(d - 1.05));
          float ribs = 0.5 + 0.5 * sin((d - 0.85) * 89.7);
          vec3 yellow = vec3(0.74, 0.59, 0.24) * (0.8 + 0.24 * vnoise(at * 3.0)) * (0.88 + 0.16 * ribs * close);
          yellow *= 1.0 - 0.35 * seam(0.2 - abs(fract(along / 0.4) - 0.5) * 0.4, 0.006, wa);
          ground = mix(ground, yellow, strip * 0.92);
        }
        // Lekeler, sakız, onarım yaması; duvar dibinde kir ve ot
        ground *= 1.0 - 0.1 * smoothstep(0.5, 0.85, vnoise(at * 0.7 + 21.0)) - 0.09 * smoothstep(0.6, 0.75, vnoise(at * 2.9));
        vec2 dots = fract(at / 0.55) - 0.5;
        vec2 cell = floor(at / 0.55);
        ground *= 1.0 - 0.3 * close * step(0.72, hash21(cell + 9.0)) * (1.0 - smoothstep(0.018, 0.03, length(dots - (vec2(hash21(cell), hash21(cell + 4.0)) - 0.5) * 0.8)));
        float mend = step(0.94, hash21(floor(at / vec2(2.6, 1.7)) + 31.0));
        ground = mix(ground, vec3(0.44, 0.435, 0.425) * (0.9 + 0.2 * vnoise(at * 6.0)), mend * 0.85);
        float foot = smoothstep(0.42, 0.0, rest);
        ground *= 1.0 - 0.3 * foot;
        ground = mix(ground, vec3(0.33, 0.40, 0.20), smoothstep(0.22, 0.04, rest) * smoothstep(0.6, 0.72, vnoise(at * 2.1 + 40.0)) * 0.75);
      }
      ground *= 1.0 - 0.4 * seam(abs(d - ${STONE}), 0.012, wd);
      base = mix(stone, ground, inside);
      // Taşın pahı ışığı yakalar.
      base *= 1.0 + 0.14 * smoothstep(0.03, 0.0, d) * (1.0 - smoothstep(0.01, 0.06, wd));
      gloss = 0.35;
    }
  }

  base = mix(base, vec3(0.93, 0.96, 0.99), uSnow * (0.12 + 0.76 * smoothstep(0.3, 0.9, n.z)));
  base *= 1.0 - uWet * 0.33;
  vec3 color;
  if (n.z > 0.95) color = floorLight(base);
  else {
    vec3 dim = mix(base, vec3(dot(base, vec3(0.35, 0.45, 0.2))) * vec3(0.86, 0.96, 1.14), uNight * 0.5);
    color = dim * (uAmbient * (0.74 + 0.26 * n.z) + uSunColor * max(dot(n, uSun), 0.0) * 0.72 + vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.34);
  }
  if (uWet > 0.01 && n.z > 0.5) {
    vec3 v = normalize(uEye - vWorld);
    vec3 sky = mix(uHorizon, uZenith, clamp(v.z * 1.6, 0.0, 1.0));
    float pool = smoothstep(0.55, 0.7, vnoise(at * 0.6) * 0.7 + vnoise(at * 2.1) * 0.3);
    color = mix(color, sky * 0.85, clamp((0.04 + 0.96 * pow(1.0 - max(v.z, 0.0), 4.0)) * (0.24 + 0.5 * pool) * (0.4 + gloss), 0.0, 0.7) * uWet);
  }
  color += beam(base, vWorld, n);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

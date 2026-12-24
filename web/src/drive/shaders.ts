/** Sürüş sahnesinin gölgelendiricileri. Işık haritayla aynıdır; renkler sRGB olarak hesaplanır. */
import { NOISE } from "../alive/city/shaders";
import { FACE } from "./ground";

/** Far ve pus: zemin, bina, araba ve ağaç aynısını kullanır. */
export const AIR = `
uniform vec4 uBeam; uniform float uBeamOn, uHazeLong;
// Arabanın iki farı: önde açılan, uzakta sönen koni
vec3 beam(vec3 base, vec3 at, vec3 n) {
  if (uBeamOn <= 0.0) return vec3(0.0);
  vec2 d = at.xy - uBeam.xy;
  float ahead = dot(d, uBeam.zw), side = dot(d, vec2(-uBeam.w, uBeam.z));
  float open = 0.9 + max(ahead, 0.0) * 0.3;
  float cone = smoothstep(0.2, 3.5, ahead) * (1.0 - smoothstep(open * 0.45, open, abs(side)));
  float lobes = 0.72 + 0.28 * exp(-pow((abs(side) - 0.7 - ahead * 0.07) / (0.7 + ahead * 0.06), 2.0));
  float facing = mix(1.0, max(dot(n.xy, -uBeam.zw), 0.0) + 0.25, 1.0 - max(n.z, 0.0));
  // Tamponun dibi patlamaz: ışık birkaç metre ötede en güçlüdür.
  float reach = smoothstep(0.0, 11.0, ahead) * exp(-ahead / 34.0);
  return (base * 1.2 + 0.03) * vec3(1.0, 0.93, 0.78) * cone * lobes * facing * reach * exp(-max(at.z - 0.6, 0.0) / 2.2) * uBeamOn;
}
vec3 hazed(vec3 color, vec3 at, vec3 eye, vec3 haze, vec3 sun, vec3 tone) {
  vec3 ray = at - eye;
  float d = length(ray);
  float f = 1.0 - exp(-pow(d / uHazeLong, 1.45));
  float toward = pow(max(dot(ray / max(d, 0.001), sun), 0.0), 6.0);
  return mix(color, mix(haze, tone, toward * 0.34), f);
}`;

const LIT = "uniform vec3 uSun, uSunColor, uAmbient, uHorizon, uZenith, uEye; uniform float uNight, uLit, uSnow, uWet, uTime;";

/** `NEAR`: bu yarıçapın içi ayrıntılı bina; `FAR`: dışı tek kutu. */
export const HOUSE_VERTEX = `
attribute vec4 aNormal; attribute vec2 aUv; attribute vec4 aTint; attribute vec2 aHome;
varying vec3 vNormal; varying vec2 vUv; varying vec4 vTint; varying float vKind; varying vec3 vWorld; varying float vRise;
uniform vec2 uCenter; uniform float uReach;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  float d = distance((modelMatrix * vec4(aHome, 0.0, 1.0)).xy, uCenter);
#ifdef FAR
  vRise = step(uReach * 0.96, d);
#else
  vRise = 1.0 - smoothstep(uReach * 0.95, uReach, d);
#endif
  world.z *= vRise;
  vNormal = aNormal.xyz; vKind = floor(aNormal.w * 127.0 + 0.5); vUv = aUv; vTint = aTint; vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  if (vRise <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const HOUSE_SHADOW_VERTEX = `
uniform vec2 uShift, uCenter; uniform float uShadeReach; varying float vFade;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFade = 1.0 - smoothstep(uShadeReach * 0.6, uShadeReach, distance(world.xy, uCenter));
  gl_Position = projectionMatrix * viewMatrix * vec4(world.xy + uShift * world.z, 0.0, 1.0);
}`;
export const HOUSE_SKIRT_VERTEX = `
attribute float aDark; varying float vDark; uniform vec2 uCenter; uniform float uReach;
void main() {
  vec4 world = modelMatrix * vec4(position.xy, 0.0, 1.0);
  vDark = aDark * (1.0 - smoothstep(uReach * 0.25, uReach * 0.6, distance(world.xy, uCenter)));
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FLOOR_LIGHT = `
vec3 floorLight(vec3 base) {
  vec3 light = uAmbient + uSunColor * max(uSun.z, 0.0) * 0.72;
  base = mix(base, vec3(dot(base, vec3(0.35, 0.45, 0.2))) * vec3(0.86, 0.96, 1.14), uNight * 0.5);
  // Gece şehrin turuncu ışıltısı yere de vurur
  return base * (light + vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.42);
}`;

/** Şehrin altındaki uçsuz zemin. */
export const LAND_VERTEX = `
varying vec3 vWorld;
void main() { vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`;
export const LAND_FRAGMENT = `
varying vec3 vWorld; ${LIT}
${NOISE}${AIR}${FLOOR_LIGHT}
void main() {
  float w = max(fwidth(vWorld.x), fwidth(vWorld.y));
  float detail = 1.0 - smoothstep(0.15, 0.6, w);
  vec3 base = vec3(0.70, 0.665, 0.60) * (0.9 + 0.16 * vnoise(vWorld.xy * 0.045) + 0.07 * detail * (vnoise(vWorld.xy * 2.3) - 0.5));
  base = mix(base, vec3(0.93, 0.96, 0.99), uSnow * 0.94);
  vec3 color = floorLight(base) + beam(base, vWorld, vec3(0.0, 0.0, 1.0));
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

export const STREET_VERTEX = `
attribute vec4 aRoad; attribute vec2 aRoom;
varying vec4 vRoad; varying vec2 vRoom; varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vRoad = aRoad; vRoom = aRoom; vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
/** Bütün düz yüzeyler tek çizimde: türü köşeden gelir. */
export const STREET_FRAGMENT = `
varying vec4 vRoad; varying vec2 vRoom; varying vec3 vWorld; ${LIT}
${NOISE}${AIR}${FLOOR_LIGHT}
// Kenarı yumuşak çizgi; uzakta ince çizgi titremez, solar.
float stripe(float d, float wide, float w) { return (1.0 - smoothstep(wide - w * 0.5, wide + w * 0.7, d)) * min(1.0, wide * 2.4 / max(w, 0.0001)); }
void main() {
  float side = vRoad.x, along = vRoad.y, halfWide = vRoad.z, face = floor(vRoad.w + 0.5);
  vec2 at = vWorld.xy;
  float ws = fwidth(side), wa = fwidth(along);
  float w = max(fwidth(at.x), fwidth(at.y));
  float fine = 1.0 - smoothstep(0.04, 0.22, w);
  float mid = 1.0 - smoothstep(0.2, 0.9, w);
  float grain = vnoise(at * 9.0) - 0.5, patches = vnoise(at * 0.16) - 0.5;
  vec3 base; float paint = 0.0, gloss = 0.0;

  if (face < 29.5 || abs(face - ${FACE.busway}.0) < 0.5 || abs(face - ${FACE.runway}.0) < 0.5) {
    // Asfalt: yamalı, tekerlek izli
    base = vec3(0.315, 0.32, 0.335) * (1.0 + patches * 0.22 + grain * 0.2 * fine);
    float mend = step(0.83, hash21(floor(at / vec2(5.5, 3.5)) + 2.0)) * step(0.35, hash21(floor(at / 19.0)));
    base *= 1.0 - mend * 0.13 * mid;
    gloss = 0.5 + patches;
    bool busway = abs(face - ${FACE.busway}.0) < 0.5, runway = abs(face - ${FACE.runway}.0) < 0.5;
    float both = step(9.5, face) * step(face, 29.5);
    float lanes = busway ? 1.0 : runway ? 0.0 : face - both * 10.0;
    if (busway) base *= vec3(1.12, 0.93, 0.88);
    float room = min(vRoom.x, vRoom.y);
    if (lanes > 0.5 && halfWide > 2.1) {
      float laneWide = 2.0 * halfWide / lanes;
      float s = (side + halfWide) / laneWide;
      float rut = abs(abs(fract(s) - 0.5) * laneWide - 0.85);
      base *= 1.0 - 0.07 * (1.0 - smoothstep(0.1, 0.45, rut)) * mid;
      float open = smoothstep(0.4, 1.2, room);
      float edge = step(both > 0.5 ? 3.7 : 2.6, halfWide);
      paint = stripe(abs(abs(side) - halfWide + 0.32), 0.07, ws) * edge * open;
      float cut = round(s);
      float inner = step(0.5, cut) * step(cut, lanes - 0.5);
      float dash = smoothstep(-wa, wa, 0.2 - abs(fract(along / 9.0) - 0.5));
      float middle = both * step(abs(cut - lanes * 0.5), 0.1);
      float d = abs(s - cut) * laneWide;
      float line = middle * step(3.5, lanes) > 0.5 ? stripe(abs(d - 0.13), 0.06, ws) : stripe(d, 0.065, ws) * dash;
      float drawn = both > 0.5 ? step(3.7, halfWide) : 1.0;
      paint = max(paint, line * inner * open * drawn);
      // Kavşak ağzında yaya geçidi ve dur çizgisi
      if (halfWide > 3.0 && !busway && (both > 0.5 || lanes < 2.5)) {
        float zebra = smoothstep(1.3 - wa, 1.3 + wa, room) * (1.0 - smoothstep(4.3 - wa, 4.3 + wa, room));
        float bars = smoothstep(-ws, ws, 0.25 - abs(fract(side / 1.05) - 0.5)) * step(abs(side), halfWide - 0.45);
        paint = mix(paint, bars * 0.95, zebra);
        float stop = stripe(abs((both > 0.5 && side > 0.0 ? vRoom.x : vRoom.y) - 5.5), 0.2, wa) * step(abs(side), halfWide - 0.4);
        paint = max(paint, stop);
      }
      paint *= 0.82 + 0.28 * vnoise(at * 3.1);
    }
    if (runway) paint = max(stripe(abs(side), 0.45, ws) * step(fract(along / 50.0), 0.6), stripe(abs(abs(side) - halfWide + 1.5), 0.45, ws));
    // Kaldırımın dibinde biriken toz
    base *= 1.0 - 0.16 * smoothstep(0.7, 0.0, halfWide - abs(side)) * step(0.5, lanes);
    base = mix(base, vec3(0.86, 0.865, 0.85), clamp(paint, 0.0, 1.0) * 0.92);
    float ruts = lanes > 0.5 ? smoothstep(0.2, 0.55, abs(abs(fract((side + halfWide) / (2.0 * halfWide / lanes)) - 0.5) * 2.0 * halfWide / lanes - 0.85)) : 1.0;
    base = mix(base, vec3(0.9, 0.93, 0.97), uSnow * (0.22 + 0.6 * ruts));
  } else {
    if (face < 30.5) {
      // Kaldırım: açık bordür taşı ve parke
      float d = abs(side) - halfWide;
      vec2 tile = at / 0.42;
      float joint = max(stripe(abs(fract(tile.x) - 0.5) - 0.44, 0.0, 0.02) , 0.0);
      vec2 q = abs(fract(tile) - 0.5);
      joint = smoothstep(0.44, 0.49, max(q.x, q.y)) * fine;
      base = vec3(0.62, 0.595, 0.555) * (0.94 + 0.12 * hash21(floor(tile)) * fine + patches * 0.14) * (1.0 - joint * 0.16);
      float curb = 1.0 - smoothstep(0.3 - ws, 0.3 + ws, d);
      base = mix(base, vec3(0.80, 0.79, 0.765) * (1.0 - 0.25 * stripe(abs(fract(along) - 0.5) - 0.0, 0.012, wa) * fine), curb);
      base *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.07 + ws, abs(d - 0.33)));
      base *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.1 + ws, d));
    } else if (face < 31.5 || abs(face - ${FACE.plaza}.0) < 0.5) {
      vec2 tile = at / 0.8;
      vec2 q = abs(fract(tile) - 0.5);
      base = vec3(0.68, 0.645, 0.59) * (0.95 + 0.1 * hash21(floor(tile)) * mid + patches * 0.12) * (1.0 - smoothstep(0.46, 0.49, max(q.x, q.y)) * 0.14 * fine);
    } else if (face < 32.5) base = vec3(0.66, 0.63, 0.58) * (0.8 + 0.3 * smoothstep(0.1, 0.2, fract(along / 0.6)) * mid);
    else if (face < 34.5) {
      bool tram = face > 33.5;
      base = tram ? vec3(0.44, 0.43, 0.42) * (0.94 + 0.12 * hash21(floor(at / 0.3)) * fine) : vec3(0.47, 0.43, 0.39) * (0.85 + 0.4 * vnoise(at * 5.0) * mid);
      if (!tram) base = mix(base, vec3(0.62, 0.6, 0.56), step(abs(fract(along / 0.7) - 0.5), 0.18) * step(abs(side), 1.25) * mid * 0.7);
      base = mix(base, vec3(0.2), stripe(abs(abs(side) - 0.68), 0.05, ws) * 0.8);
      base = mix(base, vec3(0.74, 0.76, 0.78), stripe(abs(abs(side) - 0.75), 0.04, ws));
      gloss = 0.2;
    } else if (face < 38.0) base = vec3(0.56, 0.48, 0.38) * (0.85 + 0.3 * vnoise(at * 1.4));
    else {
      float blades = vnoise(at * 6.0) * mid;
      vec3 grass = mix(vec3(0.44, 0.56, 0.31), vec3(0.55, 0.62, 0.36), vnoise(at * 0.09));
      base = grass * (0.86 + 0.24 * blades + patches * 0.12);
      if (abs(face - ${FACE.wood}.0) < 0.5) base *= vec3(0.8, 0.86, 0.78);
      if (abs(face - ${FACE.graves}.0) < 0.5) base = mix(base, vec3(0.8, 0.79, 0.75), step(0.9, hash21(floor(at / vec2(1.3, 2.4)))) * mid);
      if (abs(face - ${FACE.pitch}.0) < 0.5) base = mix(vec3(0.33, 0.55, 0.32), vec3(0.38, 0.61, 0.36), step(0.5, fract(at.x / 9.0)));
    }
    base = mix(base, vec3(0.93, 0.96, 0.99), uSnow * 0.88);
  }
  vec3 color = floorLight(base * (1.0 - uWet * 0.36));
  if (uWet > 0.01) {
    // Islak yer göğü ve lambaları yansıtır; çukurlarda su birikir.
    vec3 v = normalize(uEye - vWorld);
    float pool = smoothstep(0.52, 0.66, vnoise(at * 0.32) * 0.7 + vnoise(at * 1.3) * 0.3);
    vec3 r = vec3(-v.xy, v.z);
    vec3 sky = mix(uHorizon, uZenith, clamp(r.z * 1.6, 0.0, 1.0));
    float f = 0.04 + 0.96 * pow(1.0 - max(v.z, 0.0), 4.0);
    color = mix(color, sky * (0.8 + 0.12 * vnoise(at * 5.0 + uTime)), clamp(f * (0.34 + pool * 0.6) * (0.5 + gloss * 0.5), 0.0, 0.8) * uWet);
  }
  color += beam(base, vWorld, vec3(0.0, 0.0, 1.0)) * (1.0 + paint * 0.5);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

/** Köprü tabliyesinin yanı, korkuluk ve ayaklar. */
export const GUARD_VERTEX = `
varying vec3 vNormal, vWorld;
void main() { vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; vNormal = normal; gl_Position = projectionMatrix * viewMatrix * world; }`;
export const GUARD_FRAGMENT = `
varying vec3 vNormal, vWorld; ${LIT}
${NOISE}${AIR}
void main() {
  vec3 n = normalize(vNormal);
  vec3 base = vec3(0.74, 0.745, 0.735) * (0.93 + 0.12 * vnoise(vWorld.xy * 0.7 + vWorld.z));
  vec3 color = base * (uAmbient * (0.72 + 0.28 * n.z) + uSunColor * max(dot(n, uSun), 0.0) * 0.62);
  color += base * vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.3 + beam(base, vWorld, n);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

export const SEA_FRAGMENT = `
varying vec3 vWorld; ${LIT} uniform vec3 uWater, uMoon; uniform float uWind, uMoonlight;
${NOISE}${AIR}
float swell(vec2 p, float t) {
  return vnoise(p * vec2(1.0, 0.62) + vec2(t * 0.55, t * 0.21)) * 0.55 + vnoise(p * vec2(1.9, 1.25) - vec2(t * 0.32, t * 0.5) + 17.0) * 0.3 + vnoise(p * 4.3 + vec2(-t * 0.6, t * 0.44) + 41.0) * 0.15;
}
void main() {
  // Dalga boyu ekranda sabit kalır: uzaktaki su karıncalanmaz.
  float w = max(length(dFdx(vWorld.xy)), length(dFdy(vWorld.xy)) * 0.45);
  float level = max(log2(max(w, 0.02)) + 4.6, 1.0);
  float o = floor(level), k = fract(level), s1 = exp2(o), s2 = exp2(o + 1.0), e = 0.08, t = uTime * 0.9;
  vec2 p1 = vWorld.xy / s1, p2 = vWorld.xy / s2;
  float h = mix(swell(p1, t), swell(p2, t), k);
  float hx = mix(swell(p1 + vec2(e, 0.0), t), swell(p2 + vec2(e, 0.0), t), k);
  float hy = mix(swell(p1 + vec2(0.0, e), t), swell(p2 + vec2(0.0, e), t), k);
  float rough = 0.2 + uWind * 0.3;
  vec3 n = normalize(vec3((h - hx) / e * rough, (h - hy) / e * rough, 1.0));
  vec3 v = normalize(uEye - vWorld);
  vec3 r = reflect(-v, n);
  float fresnel = 0.035 + 0.965 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 sky = mix(uHorizon, uZenith, clamp(abs(r.z) * 1.25, 0.0, 1.0));
  vec3 color = mix(uWater * (0.84 + 0.28 * h), sky, clamp(fresnel * 1.1 + 0.04, 0.0, 0.72));
  float hit = max(dot(r, uSun), 0.0);
  color += uSunColor * (pow(hit, 300.0) * 1.0 + pow(hit, 24.0) * 0.16) * (1.0 - uNight);
  float moon = max(dot(normalize(reflect(-v, normalize(vec3(n.xy * 0.62, 1.0)))), uMoon), 0.0);
  color += vec3(0.78, 0.86, 1.0) * (pow(moon, 700.0) * 1.3 + pow(moon, 60.0) * 0.26) * uMoonlight;
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;
/** Rıhtım: taş kenar ve ona vuran köpük. */
export const QUAY_VERTEX = `
attribute vec2 aIn; attribute vec2 aEdge; varying vec2 vEdge; varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position.xy, 0.0, 1.0);
  world.xy += aIn * (aEdge.x * 5.6 - 1.1);
  vEdge = vec2(aEdge.x * 5.6, aEdge.y); vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const QUAY_FRAGMENT = `
varying vec2 vEdge; varying vec3 vWorld; ${LIT}
${NOISE}${AIR}${FLOOR_LIGHT}
void main() {
  float d = vEdge.x;
  float stone = 1.0 - smoothstep(1.35, 1.42, d);
  vec3 base = vec3(0.72, 0.7, 0.66) * (0.9 + 0.16 * vnoise(vWorld.xy * 1.5)) * (1.0 - 0.3 * smoothstep(1.0, 1.35, d));
  float foam = smoothstep(0.35, 0.85, vnoise(vec2(vEdge.y * 0.5, uTime * 0.4 + d)) + (1.0 - (d - 1.4) / 4.2) * 0.45) * (1.0 - smoothstep(1.4, 5.4, d));
  vec3 color = mix(uAmbient * 0.95 + uSunColor * max(uSun.z, 0.0) * 0.4, floorLight(base) + beam(base, vWorld, vec3(0.0, 0.0, 1.0)), stone);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), max(stone, foam * 0.6));
}`;

/** Arabalar. `aKind`: 0 mat, 1 boya, 2 cam, 3 far, 4 stop, 5 iç ışık, 6 taksi levhası. */
export const CAR_VERTEX = `
attribute vec3 color; attribute float aKind; varying vec3 vNormal, vWorld, vColor; varying float vKind, vStop;
#ifdef USE_INSTANCING
attribute float aStop;
#else
uniform float uStop;
#endif
uniform vec3 uPaint;
void main() {
  mat4 place = modelMatrix;
  vec3 paint = uPaint;
#ifdef USE_INSTANCING
  place = modelMatrix * instanceMatrix;
  vStop = aStop;
#else
  vStop = uStop;
#endif
#ifdef USE_INSTANCING_COLOR
  paint = instanceColor;
#endif
  vec4 world = place * vec4(position, 1.0);
  vWorld = world.xyz; vNormal = normalize(mat3(place) * normal);
  vKind = aKind;
  vColor = abs(aKind - 1.0) < 0.5 ? color * paint : color;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const CAR_FRAGMENT = `
varying vec3 vNormal, vWorld, vColor; varying float vKind, vStop; ${LIT} uniform float uSelf;
${AIR}
void main() {
  if (abs(vKind - 5.0) < 0.5 && uNight < 0.35) discard;
  vec3 n = normalize(vNormal), v = normalize(uEye - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  vec3 r = reflect(-v, n);
  float graze = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  // Boyada ve camda göğün, altta asfaltın yansıması
  vec3 sky = mix(uHorizon, uZenith, clamp(r.z * 1.3, 0.0, 1.0));
  vec3 around = mix(uAmbient * 0.3, sky, smoothstep(-0.12, 0.14, r.z));
  float direct = max(dot(n, uSun), 0.0);
  vec3 light = uAmbient * (0.7 + 0.3 * n.z) + uSunColor * direct * 0.7 + vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.5;
  vec3 base = mix(vColor, vec3(0.93, 0.96, 1.0), uSnow * smoothstep(0.6, 0.95, n.z) * (1.0 - uSelf) * 0.8);
  vec3 color = base * light;
  float shine = pow(max(dot(r, uSun), 0.0), 160.0) * (1.0 - uNight);
  if (abs(vKind - 1.0) < 0.5) color = mix(color, around, 0.07 + 0.5 * graze) + uSunColor * shine * 0.8;
  else if (abs(vKind - 2.0) < 0.5) color = mix(vec3(0.07, 0.09, 0.11) * light, around, 0.26 + 0.6 * graze) + uSunColor * shine;
  else if (abs(vKind - 3.0) < 0.5) color = mix(color, vec3(1.0, 0.96, 0.84), max(uNight, uWet * 0.6));
  else if (abs(vKind - 4.0) < 0.5) color = mix(color * 0.8, vec3(1.0, 0.16, 0.1), max(uNight * 0.62, vStop));
  else if (abs(vKind - 5.0) < 0.5) color = mix(vColor, vec3(1.0, 0.86, 0.6), 0.5) * 0.92;
  else if (abs(vKind - 6.0) < 0.5) color = mix(color, vColor * 1.08, uNight);
  else color += uSunColor * shine * 0.12;
  if (uSelf < 0.5) color += beam(base, vWorld, n);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;
/** Arabanın altındaki yumuşak karanlık. */
export const BLOB_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0; mat4 place = modelMatrix;
#ifdef USE_INSTANCING
  place = modelMatrix * instanceMatrix;
#endif
  gl_Position = projectionMatrix * viewMatrix * place * vec4(position, 1.0);
}`;
export const BLOB_FRAGMENT = `
varying vec2 vUv;
void main() {
  vec2 q = smoothstep(vec2(1.0), vec2(0.52, 0.4), abs(vUv));
  gl_FragColor = vec4(0.02, 0.025, 0.04, q.x * q.y * 0.62);
}`;

export const TREE_VERTEX = `
varying vec3 vNormal, vColor, vWorld; varying float vSeed; uniform float uTime, uWind;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].y * 0.071);
  world.xy += world.z * 0.02 * (0.3 + uWind) * vec2(sin(uTime * 1.3 + vSeed * 40.0), cos(uTime * 1.1 + vSeed * 31.0));
  vNormal = normal; vColor = color; vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const TREE_FRAGMENT = `
varying vec3 vNormal, vColor, vWorld; varying float vSeed; ${LIT}
${NOISE}${AIR}
void main() {
  vec3 n = normalize(vNormal);
  vec3 base = vColor * (0.86 + 0.26 * vSeed) * (0.86 + 0.28 * vnoise(vWorld.xy * 2.6 + vWorld.z * 2.1));
  base = mix(base, base * vec3(1.14, 1.0, 0.74), step(0.72, vSeed) * 0.6);
  base = mix(base, vec3(0.94, 0.97, 1.0), uSnow * smoothstep(0.1, 0.7, n.z) * 0.85);
  vec3 color = base * (uAmbient * (0.72 + 0.28 * n.z) + uSunColor * max(dot(n, uSun), 0.0) * 0.6);
  color = mix(color, color * vec3(0.5, 0.62, 0.8), uNight * 0.5);
  color += base * vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.5 + beam(base, vWorld, n) * 0.7;
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

/** Lambanın yere düşen ışığı ve ampulünün halesi. */
export const POOL_VERTEX = `
varying vec2 vUv; varying float vAway; uniform vec3 uEye;
void main() {
  vUv = uv * 2.0 - 1.0; vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vAway = distance(world.xyz, uEye);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const POOL_FRAGMENT = `
varying vec2 vUv; varying float vAway; uniform float uNight, uLit;
void main() {
  float d = length(vUv);
  float a = pow(max(0.0, 1.0 - d), 1.7) * 0.4 * uNight * min(1.0, 0.35 + uLit * 1.8) * (1.0 - smoothstep(120.0, 260.0, vAway));
  gl_FragColor = vec4(vec3(1.0, 0.7, 0.38) * a, 0.0);
}`;
export const BULB_VERTEX = `
uniform float uSize; uniform vec3 uEye; varying float vNear;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
  float d = distance(world.xyz, uEye);
  gl_PointSize = clamp(uSize / max(d, 1.0), 2.0, 90.0);
  vNear = 1.0 - smoothstep(700.0, 1300.0, d);
}`;
export const BULB_FRAGMENT = `
uniform float uNight, uLit; varying float vNear;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (pow(max(0.0, 1.0 - d), 2.6) * 0.55 + smoothstep(0.2, 0.06, d) * 0.9) * uNight * min(1.0, 0.35 + uLit * 1.8) * vNear;
  gl_FragColor = vec4(vec3(1.0, 0.78, 0.46) * a, 0.0);
}`;

/** Lastik izi. */
export const SKID_VERTEX = `
attribute float aInk; varying float vInk;
void main() { vInk = aInk; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const SKID_FRAGMENT = "varying float vInk; void main() { gl_FragColor = vec4(0.03, 0.03, 0.035, vInk); }";
/** Lastikten kalkan duman ve toz. */
export const PUFF_VERTEX = `
attribute vec4 aPuff; uniform float uScale; varying float vLife, vDust;
void main() {
  vec4 world = vec4(position, 1.0);
  vLife = aPuff.x; vDust = aPuff.z;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_PointSize = clamp(aPuff.y * uScale / max(gl_Position.w, 1.0), 0.0, 220.0);
}`;
export const PUFF_FRAGMENT = `
varying float vLife, vDust; uniform vec3 uAmbient;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  vec3 tone = mix(vec3(0.9), vec3(0.72, 0.64, 0.52), vDust);
  gl_FragColor = vec4(tone * (uAmbient * 0.9 + 0.08), smoothstep(1.0, 0.1, d) * vLife * 0.34);
}`;
/** Göğün kendisi haritanınkidir; burada en arkaya, ufuk çizgisine kadar serilir. */
export const SKY_VERTEX = "varying vec2 vNdc; void main() { vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }";

/** Dükkân tabelası; gece içinden ışır. */
export const SIGN_VERTEX = `
varying vec2 vUv; varying vec3 vWorld, vNormal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vUv = uv; vWorld = world.xyz; vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const SIGN_FRAGMENT = `
varying vec2 vUv; varying vec3 vWorld, vNormal; uniform sampler2D uMap; ${LIT}
${AIR}
void main() {
  vec3 base = texture2D(uMap, vUv).rgb;
  vec3 n = normalize(vNormal);
  vec3 color = base * (uAmbient * 0.85 + uSunColor * max(dot(n, uSun), 0.0) * 0.6);
  color = mix(color, base * 1.02, uNight * 0.82) + beam(base, vWorld, n);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

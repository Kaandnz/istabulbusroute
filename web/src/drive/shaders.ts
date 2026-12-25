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

export const LIT = "uniform vec3 uSun, uSunColor, uAmbient, uHorizon, uZenith, uEye; uniform float uNight, uLit, uSnow, uWet, uTime;";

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
  // Yamaçtaki binanın tabanı aşağı uzar: vadi yanında altı açık kalmaz.
  float sunk = step(position.z, 0.05) * 9.0;
  world.z -= sunk;
  vNormal = aNormal.xyz; vKind = floor(aNormal.w * 127.0 + 0.5); vUv = aUv - vec2(0.0, sunk); vTint = aTint; vWorld = world.xyz;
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
  // Kaldırımın üstünde kalsın
  vec4 world = modelMatrix * vec4(position.xy, 0.15, 1.0);
  vDark = aDark * (1.0 - smoothstep(uReach * 0.25, uReach * 0.6, distance(world.xy, uCenter)));
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const FLOOR_LIGHT = `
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
varying vec3 vWorld; ${LIT} uniform float uGarden, uTown;
${NOISE}${AIR}${FLOOR_LIGHT}
void main() {
  float w = max(fwidth(vWorld.x), fwidth(vWorld.y));
  float detail = 1.0 - smoothstep(0.15, 0.6, w);
  vec3 base = vec3(0.70, 0.665, 0.60) * (0.9 + 0.16 * vnoise(vWorld.xy * 0.045) + 0.07 * detail * (vnoise(vWorld.xy * 2.3) - 0.5));
  if (uTown > 0.01) {
    // Bitişik düzende binaların arası: beton avlu ve yer yer parke
    vec2 cell = vWorld.xy / vec2(0.42, 0.21); cell.x += 0.5 * mod(floor(cell.y), 2.0);
    float joint = max(step(fract(cell.x), 0.06), step(fract(cell.y), 0.12)) * (1.0 - smoothstep(0.03, 0.12, w));
    vec3 yard = vec3(0.585, 0.57, 0.545) * (0.88 + 0.2 * vnoise(vWorld.xy * 0.09) + 0.1 * detail * (vnoise(vWorld.xy * 3.1) - 0.5));
    vec3 brick = vec3(0.56, 0.52, 0.48) * (0.9 + 0.14 * hash21(floor(cell))) * (1.0 - 0.22 * joint);
    base = mix(base, mix(yard, brick, smoothstep(0.52, 0.56, vnoise(vWorld.xy * 0.03 + 17.0))), uTown);
  }
  if (uGarden > 0.01) {
    // Yeni semtte binaların arası: bakımsız çim, basılmış toprak, yer yer beton
    float patch1 = vnoise(vWorld.xy * 0.032 + 5.0) * 0.6 + vnoise(vWorld.xy * 0.11) * 0.28 + 0.12 * vnoise(vWorld.xy * 0.5);
    float blade = mix(0.5, vnoise(vWorld.xy * vec2(9.0, 7.0)) * 0.6 + vnoise(vWorld.xy * 2.6) * 0.4, detail);
    vec3 grass = mix(vec3(0.36, 0.43, 0.22), vec3(0.54, 0.55, 0.32), vnoise(vWorld.xy * 0.19 + 9.0)) * (0.78 + 0.44 * blade);
    vec3 soil = vec3(0.56, 0.48, 0.38) * (0.86 + 0.28 * blade);
    vec3 paved = vec3(0.6, 0.59, 0.565) * (0.94 + 0.1 * vnoise(vWorld.xy * 0.7));
    vec3 yard = mix(soil, grass, smoothstep(0.36, 0.5, patch1));
    yard = mix(yard, paved, smoothstep(0.63, 0.66, vnoise(vWorld.xy * 0.026 + 31.0)));
    base = mix(base, yard, uGarden);
  }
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
  // Kesirli tür: geçidi ham veriden gelen yol
  bool real = vRoad.w - face > 0.12;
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
    float both = step(9.5, face) * step(face, 20.5);
    bool cobble = face > 20.5 && face < 29.5;
    float lanes = busway ? 1.0 : runway || cobble ? 0.0 : face - both * 10.0;
    float close = 1.0 - smoothstep(0.012, 0.06, w);
    if (cobble) {
      // Ara sokak: şaşırtmalı kilit parke
      vec2 q = at / vec2(0.25, 0.125);
      q.x += 0.5 * mod(floor(q.y), 2.0);
      vec2 e = abs(fract(q) - 0.5) * vec2(0.25, 0.125);
      float joint = smoothstep(0.0, 0.012 + w, min(0.125 - e.x, 0.0625 - e.y));
      base = vec3(0.475, 0.462, 0.445) * (1.0 + patches * 0.2 + (hash21(floor(q)) - 0.5) * 0.2 * fine) * mix(1.0, 0.62 + 0.38 * joint, fine);
    } else {
      // İri taneli karışım ve ince çatlaklar
      base *= 1.0 + ((vnoise(at * 61.0) - 0.5) * 0.34 + (vnoise(at * 23.0 + 5.0) - 0.5) * 0.2) * close;
      float vein = abs(vnoise(at * 0.55 + vnoise(at * 1.9) * 0.35) - 0.5);
      base *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.004 + w * 0.25, vein)) * smoothstep(0.6, 0.72, vnoise(at * 0.13 + 7.0)) * close;
    }
    if (busway) base *= vec3(1.12, 0.93, 0.88);
    float room = min(vRoom.x, vRoom.y);
    if (lanes > 0.5 && halfWide > 2.1) {
      float laneWide = 2.0 * halfWide / lanes;
      float s = (side + halfWide) / laneWide;
      float rut = abs(abs(fract(s) - 0.5) * laneWide - 0.85);
      base *= 1.0 - 0.11 * (1.0 - smoothstep(0.1, 0.45, rut)) * mid;
      float lane = floor(s);
      // Kazılıp kapatılmış yer: koyu dolgu, zift çerçeve
      float cell = floor(along / 12.0);
      float roll = hash21(vec2(cell * 1.7 + lane * 13.1, floor(halfWide * 7.0) + lane));
      if (roll > 0.74) {
        vec2 c = vec2((lane + 0.5) * laneWide - halfWide + (roll - 0.87) * 3.0, (cell + 0.5) * 12.0 + (fract(roll * 37.0) - 0.5) * 4.0);
        vec2 e = abs(vec2(side, along) - c) - vec2(0.5 + 0.7 * fract(roll * 91.0), 0.8 + 2.4 * fract(roll * 53.0));
        float box = max(e.x, e.y);
        base *= 1.0 - 0.2 * (1.0 - smoothstep(-w, w, box)) * mid;
        base *= 1.0 - 0.3 * stripe(abs(box), 0.03, w) * mid;
      }
      // Rögar kapağı: halka ve ızgara deseni
      float hole = floor(along / 27.0);
      float pick = hash21(vec2(hole * 3.1, floor(halfWide * 5.0) + 4.0));
      vec2 m = vec2(side - ((floor(pick * lanes) + 0.5) * laneWide - halfWide + 0.3), along - (hole + 0.25 + 0.5 * fract(pick * 17.0)) * 27.0);
      float r = length(m);
      if (r < 0.6) {
        float lid = 1.0 - smoothstep(0.33 - w, 0.33 + w, r);
        vec2 g = abs(fract(m * 11.0) - 0.5);
        base = mix(base, vec3(0.25, 0.245, 0.24) * (0.8 + 0.5 * step(0.2, min(g.x, g.y)) * close), lid);
        base *= 1.0 - 0.5 * stripe(abs(r - 0.34), 0.018, w) - 0.16 * (1.0 - lid) * (1.0 - smoothstep(0.38, 0.55, r));
        gloss += lid * 0.5;
      }
      // Kaldırım dibinde yağmur ızgarası
      vec2 d2 = vec2(halfWide - 0.3 - abs(side), (fract(along / 23.0) - 0.5) * 23.0);
      float grate = (1.0 - smoothstep(0.2 - w, 0.2 + w, abs(d2.x))) * (1.0 - smoothstep(0.34 - w, 0.34 + w, abs(d2.y)));
      base = mix(base, vec3(0.2) * (0.35 + 1.1 * step(0.45, fract(along / 0.085)) * close + 0.5 * (1.0 - close)), grate * step(2.9, halfWide));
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
      if (!busway && (real || (halfWide > 3.0 && (both > 0.5 || lanes < 2.5)))) {
        float zebra = smoothstep(1.3 - wa, 1.3 + wa, room) * (1.0 - smoothstep(4.3 - wa, 4.3 + wa, room));
        float bars = smoothstep(-ws, ws, 0.25 - abs(fract(side / 1.05) - 0.5)) * step(abs(side), halfWide - 0.45);
        paint = mix(paint, bars * 0.95, zebra);
        float stop = stripe(abs((both > 0.5 && side > 0.0 ? vRoom.x : vRoom.y) - 5.5), 0.2, wa) * step(abs(side), halfWide - 0.4);
        paint = max(paint, stop);
      }
      // Çok şeritli yolda kavşağa yaklaşırken düz ok
      if (lanes > 2.5) {
        float left = both > 0.5 && side > 0.0 ? vRoom.x : vRoom.y;
        float v = (left < 28.0 ? left - 10.0 : left - 44.0), u = abs(fract(s) - 0.5) * laneWide;
        float shaft = (1.0 - smoothstep(0.08 - ws, 0.08 + ws, u)) * step(1.5, v) * step(v, 4.8);
        float head = (1.0 - smoothstep(v * 0.26 - ws, v * 0.26 + ws, u)) * step(0.0, v) * step(v, 1.6);
        paint = max(paint, max(shaft, head));
      }
      // Boya tekerlek altında aşınır, çatlaklardan asfalt görünür.
      paint *= (0.8 + 0.3 * vnoise(at * 3.1)) * (1.0 - 0.5 * smoothstep(0.62, 0.8, vnoise(at * 7.0)) * fine);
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
      // Görme engelli yolu: kabartmalı sarı şerit
      if (halfWide > 3.1) {
        float guide = stripe(abs(d - 1.15), 0.17, ws) * mid;
        vec2 dots = abs(fract(at / 0.07) - 0.5);
        base = mix(base, vec3(0.80, 0.63, 0.24) * (0.86 + 0.22 * step(length(dots), 0.3) * fine), guide);
      }
      vec3 stone = vec3(0.80, 0.79, 0.765);
      // Kavşak ağzında bordür sarı siyah boyalıdır.
      float mouth = min(vRoom.x, vRoom.y);
      if (halfWide > 2.8) stone = mix(stone, mix(vec3(0.17), vec3(0.90, 0.71, 0.16), smoothstep(-wa, wa, abs(fract(along / 1.3) - 0.5) - 0.25)) * (0.86 + 0.24 * vnoise(at * 4.0)), step(0.0, mouth) * step(mouth, 13.0));
      base = mix(base, stone * (1.0 - 0.25 * stripe(abs(fract(along) - 0.5) - 0.0, 0.012, wa) * fine), curb);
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
  // Kısa normal: refüjün koyu parkesi
  if (length(vNormal) < 0.7) base *= vec3(0.66, 0.65, 0.63);
  vec3 color = base * (uAmbient * (0.72 + 0.28 * n.z) + uSunColor * max(dot(n, uSun), 0.0) * 0.62);
  color += base * vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.3 + beam(base, vWorld, n);
  // Tünelin içi: gün ışığı ulaşmaz, tavan lambaları aydınlatır.
  if (length(vNormal) > 2.0) color = vec3(1.0, 0.93, 0.76);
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

/** Arabalar. `aKind`: 0 mat, 1 boya, 2 cam, 3 far, 4 stop, 5 iç ışık, 6 levha ve sinyal, 7 krom. */
export const CAR_VERTEX = `
attribute vec3 color; attribute float aKind; varying vec3 vNormal, vWorld, vColor; varying float vKind, vStop;
#ifdef USE_INSTANCING
attribute float aStop; attribute vec4 aHub; attribute vec3 aMove; uniform float uTime;
#else
uniform float uStop;
#endif
uniform vec3 uPaint;
void main() {
  mat4 place = modelMatrix;
  vec3 paint = uPaint;
  vec3 at = position, facing = normal;
  float kind = aKind;
#ifdef USE_INSTANCING
  place = modelMatrix * instanceMatrix;
  vStop = aStop;
  // Tekerlek göbeğinin çevresinde döner, öndekiler direksiyonla kırılır.
  if (aHub.z > 0.0) {
    float c = cos(aMove.x), s = sin(aMove.x);
    at -= aHub.xyz;
    at = vec3(at.x * c + at.z * s, at.y, at.z * c - at.x * s);
    facing = vec3(facing.x * c + facing.z * s, facing.y, facing.z * c - facing.x * s);
    float a = aMove.y * aHub.w, k = cos(a), q = sin(a);
    at = vec3(at.x * k - at.y * q, at.x * q + at.y * k, at.z) + aHub.xyz;
    facing = vec3(facing.x * k - facing.y * q, facing.x * q + facing.y * k, facing.z);
  }
  // Sinyal: 11 sol, 12 sağ
  if (aKind > 10.5) kind = (aKind < 11.5 ? aMove.z > 0.5 : aMove.z < -0.5) && fract(uTime * 1.5 + instanceMatrix[3].x * 0.37) < 0.55 ? 12.0 : 0.0;
#else
  vStop = uStop;
#endif
#ifdef USE_INSTANCING_COLOR
  paint = instanceColor;
#endif
  vec4 world = place * vec4(at, 1.0);
  vWorld = world.xyz; vNormal = normalize(mat3(place) * facing);
  vKind = kind;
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
  else if (vKind > 11.5) color = vec3(1.0, 0.62, 0.12) * 1.05;
  else if (vKind > 6.5) color = around * mix(vec3(1.0), vColor, 0.45) * (0.72 + 0.4 * n.z) + uSunColor * shine * 1.2 + base * light * 0.16;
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

/** Rota şeridi: gidiş yönüne akan oklar. */
export const RIBBON_VERTEX = `
attribute vec2 aLine; varying vec2 vLine; varying vec3 vWorld;
void main() { vec4 world = modelMatrix * vec4(position, 1.0); vLine = aLine; vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`;
export const RIBBON_FRAGMENT = `
varying vec2 vLine; varying vec3 vWorld; uniform vec3 uTone; uniform float uTime, uFrom, uNight;
void main() {
  float ahead = vLine.y - uFrom;
  float side = abs(vLine.x);
  // Yola boyanmış ayrı ok başları: arada asfalt görünür. Yavaşça ileri akar.
  float at = fract((vLine.y + side * 1.15) / 8.0 - uTime * 0.32) * 8.0;
  float w = fwidth(vLine.y) + 0.02;
  float arrow = smoothstep(0.0, w, at) * (1.0 - smoothstep(0.95, 0.95 + w, at)) * (1.0 - smoothstep(0.9, 1.0, side));
  // Uzakta oklar sıkışınca ince, soluk bir ize döner.
  float far = smoothstep(0.7, 2.2, w);
  float a = mix(arrow, 0.2 * (1.0 - smoothstep(0.3, 0.6, side)), far) * smoothstep(5.0, 13.0, ahead) * (1.0 - smoothstep(110.0, 190.0, ahead));
  vec3 lit = mix(uTone, vec3(1.0), 0.22 + 0.3 * (1.0 - max(uTone.r, max(uTone.g, uTone.b))));
  gl_FragColor = vec4(lit * (1.0 - uNight * 0.1), a * 0.86);
}`;
/** Sıradaki durağın göğe uzanan ışığı. */
export const BEAM_VERTEX = `
varying float vUp, vFade; uniform vec3 uEye;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vUp = position.z;
  vFade = smoothstep(9.0, 40.0, distance(world.xy, uEye.xy));
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const BEAM_FRAGMENT = `
varying float vUp, vFade; uniform vec3 uTone; uniform float uNight, uTime;
void main() {
  float a = pow(1.0 - vUp, 1.7) * (0.42 + 0.08 * sin(uTime * 3.0 - vUp * 14.0)) * vFade;
  gl_FragColor = vec4(uTone * a * mix(1.15, 0.8, uNight), 0.0);
}`;
/** Durak cebi: çerçeve ve içeri akan çizgiler. */
export const PAD_VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const PAD_FRAGMENT = `
varying vec2 vUv; uniform vec3 uTone; uniform vec2 uSize; uniform float uTime;
void main() {
  vec2 p = vUv * uSize, q = min(p, uSize - p);
  float rim = 1.0 - smoothstep(0.13, 0.2, min(q.x, q.y));
  float bars = smoothstep(0.55, 0.6, fract((p.x + p.y) * 0.42 - uTime * 0.35));
  gl_FragColor = vec4(mix(uTone, vec3(1.0), rim * 0.4), max(rim * 0.95, bars * 0.36 + 0.14));
}`;

export const TUNNEL_VERTEX = `
attribute vec4 aInfo; varying vec4 vInfo; varying vec3 vWorld;
void main() { vec4 world = modelMatrix * vec4(position, 1.0); vInfo = aInfo; vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`;
/** Tünelin kendi ışığı vardır: yirmi dört metrede bir lamba, istasyonda aydınlık salon. */
export const TUNNEL_FRAGMENT = `
varying vec4 vInfo; varying vec3 vWorld; uniform vec3 uTone, uEye; uniform vec4 uBeam;
${NOISE}
void main() {
  float kind = floor(vInfo.z + 0.5), along = vInfo.y, hall = vInfo.w;
  float w = max(fwidth(along), 0.001);
  float mid = 1.0 - smoothstep(0.3, 1.4, w);
  vec3 base; float shine = 0.0;
  if (kind < 0.5) {
    // Beton halkalar, kablolar, akan izler
    base = vec3(0.5, 0.49, 0.47) * (0.86 + 0.24 * vnoise(vWorld.xy * 0.9 + vWorld.z * 1.7));
    float ring = 1.0 - smoothstep(0.02, 0.06 + w, abs(fract(along / 1.5) - 0.5) * 1.5 - 0.68);
    base *= mix(1.0, 0.8 + 0.2 * ring, mid);
    if (hall < 0.5 && vInfo.x > 1.2 && vInfo.x < 2.6) base = mix(base, vec3(0.13), smoothstep(0.4, 0.5, fract(vInfo.x * 5.0)) * 0.8);
  } else if (kind < 1.5) {
    base = vec3(0.3, 0.285, 0.27) * (0.7 + 0.5 * vnoise(vWorld.xy * 5.0));
    float sleeper = step(abs(fract(along / 0.75) - 0.5), 0.17) * step(abs(vInfo.x), 1.3);
    base = mix(base, vec3(0.5, 0.48, 0.45), sleeper * mid);
  } else if (kind < 2.5) { base = vec3(0.72, 0.74, 0.76); shine = 0.5; }
  else if (kind < 3.5) {
    vec2 tile = vec2(along, vInfo.x) / 0.6;
    vec2 q = abs(fract(tile) - 0.5);
    base = vec3(0.7, 0.69, 0.66) * (0.94 + 0.1 * hash21(floor(tile))) * (1.0 - 0.18 * mid * smoothstep(0.45, 0.49, max(q.x, q.y)));
  } else if (kind < 4.5) base = vec3(0.93, 0.76, 0.16);
  else if (kind < 5.5) {
    // İstasyon duvarı: açık karo, hattın renginde kuşak
    vec2 tile = vec2(along / 0.5, vInfo.x / 0.5);
    vec2 q = abs(fract(tile) - 0.5);
    base = vec3(0.86, 0.86, 0.84) * (1.0 - 0.14 * mid * smoothstep(0.44, 0.49, max(q.x, q.y)));
    base = mix(base, uTone, smoothstep(4.02, 4.06, vInfo.x) * (1.0 - smoothstep(4.5, 4.54, vInfo.x)));
  } else if (kind < 6.5) { gl_FragColor = vec4(1.0, 0.97, 0.88, 1.0); return; }
  else base = vec3(0.62, 0.62, 0.6) * (1.0 - 0.1 * step(0.94, fract(along / 3.0)));
  float lamp = abs(fract((along - 9.0) / 24.0 + 0.5) - 0.5) * 24.0;
  vec3 light = hall > 0.5 ? vec3(0.86, 0.87, 0.88) * (0.88 + 0.12 * cos(along * 0.7)) : vec3(1.0, 0.88, 0.68) * (0.1 + 0.62 * exp(-lamp * lamp / 34.0));
  vec2 d = vWorld.xy - uBeam.xy;
  float ahead = dot(d, uBeam.zw);
  light += vec3(1.0, 0.95, 0.84) * smoothstep(0.0, 6.0, ahead) * exp(-ahead / 42.0) * mix(0.75, 0.1, hall);
  vec3 color = base * light + shine * 0.12 * light;
  float far = distance(vWorld, uEye);
  gl_FragColor = vec4(mix(color, vec3(0.03, 0.032, 0.036), 1.0 - exp(-pow(far / 230.0, 1.6))), 1.0);
}`;
export const TUNNEL_SIGN_FRAGMENT = `
varying vec2 vUv; varying vec3 vWorld, vNormal; uniform sampler2D uMap; uniform vec3 uEye;
void main() {
  float far = distance(vWorld, uEye);
  gl_FragColor = vec4(mix(texture2D(uMap, vUv).rgb, vec3(0.03, 0.032, 0.036), 1.0 - exp(-pow(far / 230.0, 1.6))), 1.0);
}`;

export const WAKE_VERTEX = `
attribute vec3 aFoam; varying vec3 vFoam; varying vec3 vWorld;
void main() { vec4 world = modelMatrix * vec4(position, 1.0); vFoam = aFoam; vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`;
export const WAKE_FRAGMENT = `
varying vec3 vFoam, vWorld; uniform vec3 uAmbient, uSunColor; uniform float uTime;
${NOISE}
void main() {
  float side = abs(vFoam.x);
  float froth = vnoise(vWorld.xy * 0.9 + uTime * 0.15) * 0.6 + vnoise(vWorld.xy * 2.7 - uTime * 0.2) * 0.4;
  float rim = smoothstep(0.55, 0.92, side) * smoothstep(1.0, 0.94, side);
  float a = clamp((smoothstep(0.75, 0.1, side) * 0.75 + rim) * smoothstep(0.62 - vFoam.z * 0.5, 0.95, froth + vFoam.z * 0.32), 0.0, 1.0) * vFoam.z;
  gl_FragColor = vec4(uAmbient * 0.95 + uSunColor * 0.12, a * 0.85);
}`;

/** Hedefin yerdeki halkası: dışa doğru açılan dalga. */
export const RING_VERTEX = `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const RING_FRAGMENT = `
uniform float uTime; uniform vec3 uTone; varying vec2 vAt;
void main() {
  float r = length(vAt);
  float edge = fwidth(r) + 0.012;
  float rim = smoothstep(0.62 - edge, 0.62, r) * (1.0 - smoothstep(0.74, 0.74 + edge, r));
  float wave = fract(uTime * 0.6);
  float ripple = (1.0 - smoothstep(0.0, 0.07, abs(r - wave))) * (1.0 - wave);
  float a = max(rim * 0.95, max(ripple * 0.7, (1.0 - smoothstep(0.0, 0.62, r)) * 0.12 + 0.16 * step(r, 0.62)));
  gl_FragColor = vec4(mix(uTone, vec3(1.0), rim * 0.25), a * step(r, 1.0));
}`;

/** Trafik levhası: tek dokudan göz seçer, köşeleri kesilir; farda parlar. */
export const PLATE_VERTEX = `
attribute float aCell; varying vec2 vUv, vAt; varying vec3 vWorld, vNormal; uniform float uCells;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vAt = uv * 2.0 - 1.0; vUv = vec2((aCell + uv.x) / uCells, uv.y); vWorld = world.xyz; vNormal = normalize(mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const PLATE_FRAGMENT = `
varying vec2 vUv, vAt; varying vec3 vWorld, vNormal; uniform sampler2D uMap; ${LIT}
${AIR}
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.5) discard;
  vec3 n = normalize(vNormal);
  vec3 color = t.rgb * (uAmbient * 0.85 + uSunColor * max(dot(n, uSun), 0.0) * 0.6 + uNight * uLit * 0.25) + beam(t.rgb, vWorld, n) * 1.6;
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

/** Binaya asılı parçalar: balkon, tente, tezgâh. `aRoot` binanın ortasıdır, onunla aynı yükseklikte durur. */
export const FRONT_VERTEX = `
attribute vec3 color; attribute float aKind; attribute vec3 aRoot; varying vec3 vNormal, vWorld, vColor; varying float vKind, vStop;
uniform vec2 uCenter; uniform float uLit, uFront;
void main() {
  vec3 at = position;
  // Uzakta balkon duvara çekilir; birden belirmez.
  float d = distance(instanceMatrix[3].xy, uCenter);
  float shrink = 1.0 - smoothstep(uFront * 0.72, uFront * 0.94, d);
  at.x = at.x * shrink + 0.03 * (1.0 - shrink);
  // İnce demir bir pikselden dar kalacağı yerde çekilir; yoksa yanıp söner.
  if (aKind > 9.5) { at *= 1.0 - smoothstep(26.0, 46.0, d); }
  vec4 world = modelMatrix * instanceMatrix * vec4(at, 1.0);
  vWorld = world.xyz; vNormal = normalize(mat3(instanceMatrix) * normal); vStop = 0.0;
  vKind = aKind; vColor = color;
  if (abs(aKind - 1.0) < 0.5) { vKind = 0.0; vColor = color * instanceColor; }
  // Balkon kapısının camı: akşam bazı salonlarda ışık yanar.
  if (aKind > 9.5) vKind = 0.0;
  else if (aKind > 8.5) { bool on = aRoot.z < uLit * 0.75; vKind = on ? 6.0 : 7.0; vColor = on ? vec3(1.0, 0.83, 0.55) : vec3(0.3, 0.38, 0.44); }
  gl_Position = projectionMatrix * viewMatrix * world;
  // Tam çekilen balkon hiç çizilmez: duvarla aynı düzlemde kalıp titremesin.
  if (d > uFront * 0.94) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

/** Vitrin düzlemi: 4,6 metre en, 3,4 metre boy. */
export const SHOP_VERTEX = `
attribute vec2 aRoot; attribute vec3 aShop; varying vec2 vAt; varying vec3 vWorld, vNormal; varying vec3 vShop;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vAt = vec2(uv.x * 4.6, uv.y * 3.4); vShop = aShop; vWorld = world.xyz; vNormal = normalize(mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const SHOP_FRAGMENT = `
varying vec2 vAt; varying vec3 vWorld, vNormal; varying vec3 vShop; ${LIT}
${NOISE}${AIR}
float slab(vec2 p, vec2 c, vec2 h, vec2 aa) { vec2 d = abs(p - c) - h; vec2 k = 1.0 - smoothstep(-aa, aa, d); return k.x * k.y; }
float dot1(vec2 p, vec2 c, float r, float aa) { return 1.0 - smoothstep(r - aa, r + aa, distance(p, c)); }
void main() {
  vec2 p = vAt; float kind = floor(vShop.x + 0.5), seed = vShop.y;
  vec2 aa = max(fwidth(p) * 0.7, vec2(0.004)); float a1 = max(aa.x, aa.y);
  float near = 1.0 - smoothstep(0.03, 0.12, a1);
  // Çerçevenin rengi ve içerisi türden gelir
  vec3 frame = vec3(0.2, 0.21, 0.23), room = vec3(0.34, 0.33, 0.31), lamp = vec3(1.0, 0.9, 0.72);
  if (kind == 1.0) { frame = vec3(0.93, 0.94, 0.94); room = vec3(0.86, 0.9, 0.9); lamp = vec3(0.94, 0.98, 1.0); }
  else if (kind == 2.0) { frame = vec3(0.86, 0.87, 0.86); room = vec3(0.68, 0.69, 0.66); lamp = vec3(1.0, 0.98, 0.92); }
  else if (kind == 3.0) { frame = vec3(0.3, 0.2, 0.13); room = vec3(0.36, 0.26, 0.18); lamp = vec3(1.0, 0.76, 0.44); }
  else if (kind == 4.0) { frame = vec3(0.46, 0.29, 0.16); room = vec3(0.6, 0.46, 0.31); lamp = vec3(1.0, 0.8, 0.5); }
  else if (kind == 5.0) { frame = vec3(0.55, 0.58, 0.6); room = vec3(0.52, 0.58, 0.63); lamp = vec3(0.86, 0.94, 1.0); }
  else if (kind == 6.0) { frame = vec3(0.12, 0.12, 0.13); room = vec3(0.62, 0.55, 0.56); lamp = vec3(1.0, 0.92, 0.86); }
  else if (kind == 7.0) { frame = vec3(0.16, 0.16, 0.17); room = vec3(0.74, 0.7, 0.64); lamp = vec3(1.0, 0.93, 0.8); }
  else if (kind == 8.0) { frame = vec3(0.78, 0.79, 0.79); room = vec3(0.62, 0.64, 0.63); lamp = vec3(0.96, 0.98, 1.0); }
  else if (kind == 9.0) { frame = vec3(0.88, 0.88, 0.87); room = vec3(0.86, 0.84, 0.82); lamp = vec3(1.0, 0.92, 0.88); }
  vec3 inside = room * (0.62 + 0.38 * smoothstep(0.0, 2.6, p.y));
  vec2 g = p; float h1;
  if (kind == 1.0 || kind == 2.0 || kind == 0.0 || kind == 9.0) {
    // Raflar: eczanede beyaz kutular, markette rengârenk ürünler
    float tall = kind == 1.0 ? 0.3 : 0.4; vec2 cell = vec2(p.x / (kind == 1.0 ? 0.11 : 0.17), (p.y - 0.3) / tall);
    vec2 id = floor(cell) + floor(seed * 90.0), f = fract(cell);
    vec3 goods = kind == 1.0 ? mix(vec3(0.97), vec3(hash21(id), 0.55 + 0.3 * hash21(id + 5.0), 0.75), 0.28 + 0.3 * step(0.8, hash21(id + 9.0))) : 0.25 + 0.7 * vec3(hash21(id), hash21(id + 7.0), hash21(id + 13.0));
    float box = step(0.08, f.x) * step(f.x, 0.94) * step(0.08, f.y) * step(f.y, 0.5 + 0.35 * hash21(id + 3.0)) * step(p.y, 2.15) * step(0.3, p.y);
    if (kind == 9.0) { goods = mix(vec3(0.72, 0.2, 0.18), vec3(0.9, 0.62, 0.55), hash21(id)); box *= step(p.y, 1.25); }
    inside = mix(inside, goods * 0.92, box * near * 0.85);
    inside = mix(inside, frame * 0.8, step(f.y, 0.08) * step(p.y, 2.15) * step(0.3, p.y) * near * 0.7);
  } else if (kind == 4.0) {
    // Ekmek rafları
    vec2 cell = vec2(p.x / 0.34, (p.y - 0.35) / 0.42); vec2 id = floor(cell), f = fract(cell);
    float loaf = 1.0 - smoothstep(0.8, 1.0, length((f - vec2(0.5, 0.32)) / vec2(0.45, 0.26)));
    inside = mix(inside, mix(vec3(0.86, 0.6, 0.3), vec3(0.66, 0.38, 0.16), hash21(id + seed)) * (0.75 + 0.5 * f.y), loaf * step(p.y, 2.3) * step(0.35, p.y) * near);
    inside = mix(inside, vec3(0.35, 0.22, 0.12), step(f.y, 0.07) * step(p.y, 2.3) * near);
  } else if (kind == 3.0) {
    // Masalar, oturanlar ve sarkıt lambalar
    float x = fract(p.x / 1.15) * 1.15; float id = floor(p.x / 1.15) + floor(seed * 50.0);
    inside = mix(inside, vec3(0.2, 0.13, 0.08), slab(vec2(x, p.y), vec2(0.57, 0.78), vec2(0.36, 0.03), aa));
    inside = mix(inside, vec3(0.2, 0.13, 0.08), slab(vec2(x, p.y), vec2(0.57, 0.4), vec2(0.03, 0.38), aa));
    float sits = step(0.35, hash21(vec2(id, 3.0)));
    vec3 shirt = 0.2 + 0.6 * vec3(hash21(vec2(id, 1.0)), hash21(vec2(id, 2.0)), hash21(vec2(id, 4.0)));
    inside = mix(inside, shirt, sits * slab(vec2(x, p.y), vec2(0.14, 0.92), vec2(0.13, 0.27), aa * 3.0));
    inside = mix(inside, vec3(0.75, 0.56, 0.44), sits * dot1(vec2(x, p.y), vec2(0.15, 1.34), 0.11, a1));
    inside = mix(inside, vec3(1.0, 0.86, 0.55), dot1(vec2(x, p.y), vec2(0.57, 1.98), 0.1, a1));
  } else if (kind == 5.0) {
    // Banka: buzlu cam, danışma, sağda bankamatik
    inside = mix(inside, vec3(0.78, 0.84, 0.88), step(1.0, p.y) * step(p.y, 1.55) * 0.7);
    inside = mix(inside, vec3(0.3, 0.34, 0.38), slab(p, vec2(1.2, 0.6), vec2(0.8, 0.5), aa));
  } else if (kind == 6.0) {
    // Kuaför: aynalar ve koltuklar
    float x = fract(p.x / 1.4) * 1.4;
    inside = mix(inside, vec3(0.8, 0.86, 0.9), slab(vec2(x, p.y), vec2(0.7, 1.5), vec2(0.36, 0.5), aa));
    inside = mix(inside, vec3(0.14, 0.13, 0.14), slab(vec2(x, p.y), vec2(0.7, 0.62), vec2(0.27, 0.32), aa * 2.0));
  } else if (kind == 7.0) {
    // Vitrin mankenleri
    float x = fract(p.x / 0.95) * 0.95; float id = floor(p.x / 0.95) + floor(seed * 50.0);
    vec3 cloth = 0.15 + 0.75 * vec3(hash21(vec2(id, 1.0)), hash21(vec2(id, 2.0)), hash21(vec2(id, 4.0)));
    float body = slab(vec2(x, p.y), vec2(0.47, 1.35), vec2(0.17 + 0.06 * (1.75 - p.y) * step(p.y, 1.3), 0.38), aa * 2.0);
    inside = mix(inside, cloth, body); inside = mix(inside, cloth * 0.45, slab(vec2(x, p.y), vec2(0.47, 0.68), vec2(0.13, 0.32), aa * 2.0));
    inside = mix(inside, vec3(0.9, 0.86, 0.8), dot1(vec2(x, p.y), vec2(0.47, 1.88), 0.1, a1));
  } else {
    // Büro ve muayenehane: şerit perde
    inside = mix(inside, vec3(0.86, 0.87, 0.85), 0.75 * step(0.25, fract(p.y * 9.0)) * step(1.15, p.y));
  }
  // Doğrama: kenarlar, kapı ve bölmeler
  float side = seed > 0.5 ? 3.75 : 0.85;
  float glassy = slab(p, vec2(2.3, 1.42), vec2(2.18, 1.1), aa);
  float bars = max(max(slab(p, vec2(side - 0.5, 1.3), vec2(0.035, 1.3), aa), slab(p, vec2(side + 0.5, 1.3), vec2(0.035, 1.3), aa)), slab(p, vec2(2.3, 2.12), vec2(2.2, 0.03), aa));
  bars = max(bars, slab(p, vec2(seed > 0.5 ? 1.6 : 3.0, 1.2), vec2(0.028, 1.2), aa));
  float door = slab(p, vec2(side, 1.05), vec2(0.46, 1.03), aa);
  glassy = max(glassy, door);
  float gleam = smoothstep(0.35, 0.5, fract(p.x * 0.2 + p.y * 0.1 + seed)) * smoothstep(0.75, 0.6, fract(p.x * 0.2 + p.y * 0.1 + seed));
  vec3 base = frame * (0.92 + 0.08 * vnoise(p * 3.0));
  vec3 seen = mix(inside, uHorizon, (0.12 + 0.15 * gleam) * (1.0 - uNight * 0.7));
  base = mix(base, seen, glassy * (1.0 - bars));
  base = mix(base, vec3(0.8), slab(p, vec2(side + (seed > 0.5 ? -0.36 : 0.36), 1.05), vec2(0.018, 0.22), aa));
  // Camdaki yazı ve afişler
  float paper = 0.0; vec3 ink = vec3(1.0);
  if (kind == 2.0) { vec2 c = vec2(fract(p.x / 1.05) * 1.05, p.y); paper = slab(c, vec2(0.52, 1.72), vec2(0.36, 0.25), aa) * (1.0 - door); ink = mix(vec3(0.9, 0.16, 0.14), vec3(0.98, 0.83, 0.14), step(0.5, hash21(vec2(floor(p.x / 1.05), seed)))); ink = mix(ink, vec3(1.0), slab(c, vec2(0.52, 1.68), vec2(0.22, 0.09), aa)); }
  else if (kind == 1.0) { paper = slab(p, vec2(2.3, 2.28), vec2(2.15, 0.13), aa); ink = vec3(0.82, 0.1, 0.12); }
  else if (kind == 5.0) { vec2 c = p - vec2(seed > 0.5 ? 0.62 : 3.98, 1.1); paper = slab(c, vec2(0.0), vec2(0.36, 0.95), aa); ink = mix(vec3(0.24, 0.3, 0.36), vec3(0.4, 0.78, 0.95), slab(c, vec2(0.0, 0.35), vec2(0.21, 0.17), aa)); ink = mix(ink, vec3(0.7), slab(c, vec2(0.0, -0.05), vec2(0.16, 0.08), aa)); }
  else if (kind == 8.0) { paper = slab(p, vec2(2.3, 1.1), vec2(2.15, 0.06), aa) * 0.8; ink = vec3(0.3, 0.45, 0.6); }
  base = mix(base, ink, paper);
  // Tabela sandığı ve su basmanı
  float board = step(2.62, p.y);
  base = mix(base, vec3(0.16, 0.17, 0.18), board);
  base = mix(base, vec3(0.42, 0.4, 0.38), (1.0 - smoothstep(0.24, 0.24 + aa.y, p.y)) * (1.0 - door));
  vec3 n = normalize(vNormal);
  vec3 color = base * (uAmbient * 0.86 + uSunColor * max(dot(n, uSun), 0.0) * 0.6);
  // Eczane ve bankamatik hep yanar; öteki dükkânların bir bölümü akşam kapalıdır.
  float open = kind == 1.0 || kind == 5.0 ? 1.0 : step(vShop.z, 0.25 + uLit * 0.6);
  float shine = max(glassy * (1.0 - bars) * 0.92, paper) * open * (1.0 - board);
  color = mix(color, mix(inside * lamp * 1.25, ink, paper), shine * max(uNight, 0.12));
  color += base * vec3(1.0, 0.62, 0.3) * uNight * uLit * 0.22 + beam(base, vWorld, n);
  gl_FragColor = vec4(hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor), 1.0);
}`;

/** Şehrin, denizin ve gökyüzünün gölgelendiricileri. Renkler sRGB olarak hesaplanır. */

export const NOISE = `
float hash21(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}`;

/** Bina yerden büyür: önce kendi sırası, sonra karonun yaşı ve görüş mesafesi. */
const GROW = `
uniform float uGrow, uAge, uReach; uniform vec2 uCenter;
float growth(vec2 world, float seed) {
  float near = 1.0 - smoothstep(uReach * 0.78, uReach, distance(world, uCenter));
  float mine = clamp(uAge * 1.5 - seed * 0.9, 0.0, 1.0);
  float pop = 1.0 - pow(1.0 - mine, 3.0) + sin(mine * 3.1416) * 0.12;
  return uGrow * near * pop;
}`;

export const BUILDING_VERTEX = `
attribute vec4 aNormal; attribute vec2 aUv; attribute vec4 aTint; attribute vec2 aHome;
varying vec3 vNormal; varying vec2 vUv; varying vec4 vTint; varying float vKind; varying vec3 vWorld; varying float vRise;
uniform vec3 uEye; uniform vec4 uHole;
${GROW}
// Kediyi örten bina yol verir: bakışla kedi arasında kalanlar yere kadar alçalır.
float bow(vec2 at) {
  if (uHole.w <= 0.0) return 1.0;
  vec2 ahead = normalize(uHole.xy - uEye.xy);
  float before = dot(uHole.xy - at, ahead);
  float aside = abs(dot(at - uHole.xy, vec2(-ahead.y, ahead.x)));
  float open = smoothstep(uHole.z * 0.05, uHole.z * 0.35, before) * (1.0 - smoothstep(uHole.z * 0.55, uHole.z, aside + before * 0.12));
  return 1.0 - open * uHole.w * 0.88;
}
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vRise = growth(world.xy, aTint.a);
  world.z *= vRise * bow((modelMatrix * vec4(aHome, 0.0, 1.0)).xy);
  vNormal = aNormal.xyz; vKind = floor(aNormal.w * 127.0 + 0.5); vUv = aUv; vTint = aTint; vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const BUILDING_FRAGMENT = `
varying vec3 vNormal; varying vec2 vUv; varying vec4 vTint; varying float vKind; varying vec3 vWorld; varying float vRise;
uniform vec3 uSun, uSunColor, uAmbient, uHorizon, uZenith, uFog, uEye; uniform float uNight, uLit, uSnow, uReach, uGloom, uGolden; uniform vec2 uCenter;
${NOISE}
void main() {
#ifndef DRIVE
  if (vRise < 0.02) discard;
#endif
  vec3 n = normalize(vNormal);
  float seed = vTint.a;
  vec3 base = vTint.rgb;
  float direct = max(dot(n, uSun), 0.0);
  float up = max(n.z, 0.0), up0 = smoothstep(0.2, 0.8, n.z);
  // Kasvetli havada ışıklar gündüz de yanar.
  float dim = max(uNight, uGloom * 0.8);
  vec3 glow = vec3(0.0); float bright = 0.0;

#ifdef DRIVE
  // Semt mimarisi: 4 apartman, 5 altı dükkân, 6 cami
  float fresh = step(3.5, vKind) * step(vKind, 5.5);
  // Eski şehir: 7 ev, 8 altı dükkân
  float old = step(6.5, vKind) * step(vKind, 8.5);
#else
  const float fresh = 0.0, old = 0.0;
#endif
  if (vKind < 0.5 || fresh > 0.5 || old > 0.5) {
    // Cephe: üç metrelik gözler ve katlar
    vec2 cell = vec2(vUv.x / 3.0, (vUv.y - 0.4) / 3.05);
    vec2 id = floor(cell), f = fract(cell);
    vec2 w = fwidth(cell);
    float detail = 1.0 - smoothstep(0.28, 0.75, max(w.x, w.y));
    float tall = 0.24 + step(0.55, fract(seed * 7.0)) * 0.08;
    vec2 lo = vec2(0.24, tall), hi = vec2(0.76, 0.82);
    float column = hash21(vec2(id.x, floor(seed * 173.0)));
    if (fresh > 0.5) {
      // Her sütunun penceresi bütün katlarda aynıdır: salon geniş, banyo dar ve yüksekte.
      lo = column < 0.16 ? vec2(0.38, 0.5) : column < 0.6 ? vec2(0.2, 0.31) : vec2(0.27, 0.31);
      hi = vec2(1.0 - lo.x, 0.74);
    }
    // Eski evin penceresi dar ve boyludur.
    if (old > 0.5) { lo = vec2(0.29, 0.2); hi = vec2(0.71, 0.8); }
    vec2 soft = max(w, vec2(0.004));
    vec2 pane = smoothstep(lo - soft, lo + soft, f) * (1.0 - smoothstep(hi - soft, hi + soft, f));
    float window = pane.x * pane.y * step(0.0, id.y);
    // Pencere çerçevesi ve kat silmesi
    vec2 lo2 = lo - 0.055, hi2 = hi + 0.055;
    vec2 rim = smoothstep(lo2 - soft, lo2 + soft, f) * (1.0 - smoothstep(hi2 - soft, hi2 + soft, f));
    float frame = max(0.0, rim.x * rim.y - window);
    float band = (1.0 - smoothstep(0.03, 0.03 + w.y * 1.5, f.y)) * step(0.5, id.y);
    // Bazı gözlerde balkon
    float balcony = step(0.72, hash21(vec2(id.x, floor(seed * 91.0)))) * step(0.5, id.y) * (1.0 - smoothstep(0.2, 0.2 + soft.y, f.y)) * (1.0 - max(fresh, old));
    float shop = step(id.y, 0.5) * step(fresh > 0.5 ? (vKind > 4.5 ? 0.14 : 2.0) : old > 0.5 ? (vKind > 7.5 ? 0.16 : 2.0) : 0.35, hash21(vec2(floor(id.x / 2.0), seed * 47.0)));
    vec3 view = vec3(0.35, 0.44, 0.5) + 0.16 * hash21(id + seed);
    vec3 glass = mix(view, uHorizon, 0.32) * (1.0 - uNight * 0.45);
    if (fresh > 0.5) {
      // İki renkli sıva: pencere araları, sütunlar ya da kat bandı; bazı binalar düzdür.
      float tone = fract(seed * 23.0), plan = fract(seed * 11.0);
      vec3 accent = tone < 0.25 ? vec3(0.7, 0.42, 0.32) : tone < 0.45 ? vec3(0.52, 0.45, 0.4) : tone < 0.65 ? vec3(0.55, 0.58, 0.6) : tone < 0.82 ? vec3(0.82, 0.66, 0.38) : vec3(0.52, 0.6, 0.5);
      float trim = plan < 0.3 ? step(lo.x - 0.06, f.x) * step(f.x, hi.x + 0.06) * step(0.16, column) : plan < 0.52 ? step(0.72, column) : plan < 0.68 ? step(0.86, f.y) : 0.0;
      base = mix(base, mix(base, accent, 0.72), trim * step(0.5, id.y) * (0.35 + 0.65 * detail));
      // Yağmurun ve yılların izi
      base *= 0.95 + 0.07 * vnoise(vec2(vUv.x * 0.9, vUv.y * 0.22) + seed * 40.0);
    }
    if (old > 0.5) {
      float make = fract(seed * 13.0);
      // Kesme taş, ahşap kaplama ya da dökülen sıva
      if (make < 0.3) {
        vec2 block = vec2(vUv.x / 0.82 + 0.5 * mod(floor(vUv.y / 0.38), 2.0), vUv.y / 0.38);
        float joint = max(step(fract(block.x), 0.03), step(fract(block.y), 0.07));
        base *= (0.9 + 0.17 * hash21(floor(block) + seed)) * (1.0 - 0.2 * joint * detail);
      } else if (make < 0.52) {
        base *= mix(1.0, 0.9 + 0.12 * smoothstep(0.0, 0.7, fract(vUv.y / 0.24)), 1.0 - smoothstep(0.1, 0.5, w.y * 12.0)) * (0.94 + 0.1 * hash21(vec2(floor(vUv.y / 0.24), seed)));
      } else {
        float worn = smoothstep(0.66, 0.74, vnoise(vec2(vUv.x * 0.55, vUv.y * 0.5) + seed * 60.0));
        base = mix(base, vec3(0.62, 0.5, 0.42), worn * 0.45);
      }
      base *= 0.9 + 0.13 * vnoise(vec2(vUv.x * 1.1, vUv.y * 0.2) + seed * 40.0);
      // Pencere üstü silme ve bazı evlerde panjur kanatları
      float lintel = step(lo.x - 0.09, f.x) * step(f.x, hi.x + 0.09) * step(hi.y + 0.05, f.y) * step(f.y, hi.y + 0.1) * step(0.5, id.y);
      base = mix(base, min(base * 1.22, vec3(0.95)), lintel * detail);
      if (fract(seed * 29.0) < 0.38 && id.y > 0.5) {
        float wing = step(lo.y, f.y) * step(f.y, hi.y) * max(step(lo.x - 0.2, f.x) * step(f.x, lo.x - 0.05), step(hi.x + 0.05, f.x) * step(f.x, hi.x + 0.2));
        vec3 paint = fract(seed * 41.0) < 0.5 ? vec3(0.24, 0.36, 0.3) : vec3(0.42, 0.27, 0.19);
        base = mix(base, paint * (0.82 + 0.24 * step(0.5, fract(f.y * 26.0))), wing * detail);
      }
    }
    base = mix(base, base * 0.86, band * 0.7 * detail);
    base = mix(base, vec3(1.0), frame * (0.42 + 0.43 * fresh) * detail * (1.0 - uNight * 0.8));
    base = mix(base, base * 0.8, balcony * 0.75 * detail);
    base = mix(base, mix(glass, vec3(0.62, 0.48, 0.38), shop * 0.35), window * detail);
    base = mix(base, base * 0.93, (1.0 - detail) * 0.7);
    // Yere yakın hafif koyuluk binayı zemine oturtur
    base *= 0.8 + 0.2 * smoothstep(0.0, 5.0, vWorld.z);
    float roll = hash21(id * 1.7 + floor(seed * 251.0));
    float on = step(roll, uLit * (0.7 + 0.6 * fract(seed * 13.0)) + shop * uLit * 0.6);
    vec3 warm = mix(vec3(1.0, 0.68, 0.33), vec3(1.0, 0.86, 0.6), hash21(id + 3.1));
    warm = mix(warm, vec3(0.66, 0.82, 1.0), step(0.95, hash21(id + 9.7)));
    float far = uLit * (1.0 - detail) * (0.12 + 0.75 * pow(hash21(floor(vUv / 7.0) + floor(seed * 91.0)), 2.6));
    // Yanan pencere kendi rengini alır; üstüne binip beyazlamaz.
    glow = warm * (0.86 + 0.3 * hash21(id + 5.5));
    bright = window * on * detail + far;
#ifdef DRIVE
    // Yakından bakınca her pencerenin içi ayrıdır: perde, loş köşe
    float sash = (1.0 - smoothstep(0.012, 0.012 + soft.x, abs(f.x - 0.5))) + (1.0 - smoothstep(0.012, 0.012 + soft.y, abs(f.y - 0.66))) * (1.0 - fresh);
    float still = window * detail * (1.0 - smoothstep(0.03, 0.12, w.x)) * step(0.5, id.y);
    base = mix(base, base * (0.72 + 0.5 * smoothstep(0.25, 0.85, f.y + (f.x - 0.5) * 0.5)), still);
    base = mix(base, vec3(0.86, 0.85, 0.82), clamp(sash, 0.0, 1.0) * still);
    if (fresh > 0.5) {
      // Tül perde ve yarıya inmiş panjur
      float tulle = step(0.3, hash21(id + seed * 7.0)) * smoothstep(0.05, 0.9, abs(f.x - 0.5) * 2.0 / (hi.x - lo.x) + 0.25 * hash21(id + 2.0));
      base = mix(base, vec3(0.88, 0.87, 0.84) * (0.92 + 0.08 * sin(f.x * 90.0)), tulle * 0.62 * still * (1.0 - uNight * 0.6));
      float blind = step(0.8, hash21(id + seed * 17.0)) * step(mix(0.4, 0.68, hash21(id + 4.0)), f.y);
      base = mix(base, vec3(0.9, 0.9, 0.88) * (0.9 + 0.1 * step(0.5, fract(f.y * 42.0))), blind * still);
    }
    // Pencere altında denizlik
    base = mix(base, base * 0.72, (1.0 - smoothstep(0.012, 0.03, abs(f.y - lo.y + 0.075))) * step(0.2, f.x) * step(f.x, 0.8) * step(0.5, id.y) * detail);
    float veil = vnoise(vec2(f.x * 5.0 + id.x * 7.0, f.y * 1.6 + id.y * 5.0));
    glow *= mix(1.0, 0.62 + 0.4 * veil - 0.16 * smoothstep(0.4, 0.8, f.y), detail);
    // Kaldırımdan bakınca: vitrin, tabela, tente; dükkân yoksa apartman kapısı
    float close = 1.0 - smoothstep(0.08, 0.3, w.x);
    if (close > 0.0 && id.y < 0.5 && vUv.y > 0.0 && vUv.y < 3.45) {
      float unit = floor(id.x / 2.0);
      vec2 q = vec2((vUv.x - unit * 6.0) / 6.0, vUv.y);
      vec2 aa = max(vec2(w.x * 0.5, w.y * 3.05), vec2(0.002, 0.01));
      vec3 front = vTint.rgb * 0.94; float shine = 0.0;
      if (shop > 0.5) {
        float pick = hash21(vec2(unit + 3.0, seed * 19.0));
        vec3 tone = pick < 0.2 ? vec3(0.66, 0.13, 0.12) : pick < 0.36 ? vec3(0.1, 0.27, 0.5) : pick < 0.5 ? vec3(0.09, 0.36, 0.27) : pick < 0.64 ? vec3(0.88, 0.62, 0.13) : pick < 0.8 ? vec3(0.17, 0.18, 0.2) : vec3(0.86, 0.84, 0.79);
        float inner = smoothstep(0.03 - aa.x, 0.03 + aa.x, q.x) * (1.0 - smoothstep(0.97 - aa.x, 0.97 + aa.x, q.x));
        float pane2 = inner * smoothstep(0.42 - aa.y, 0.42 + aa.y, q.y) * (1.0 - smoothstep(2.5 - aa.y, 2.5 + aa.y, q.y));
        float bar = 1.0 - smoothstep(0.006, 0.006 + aa.x * 1.5, abs(fract(q.x * 3.0) - 0.5) > 0.48 ? 0.0 : 0.02);
        // İçeride raflar ve ürünler, camda göğün eğik parıltısı
        vec2 shelf = vec2(floor(q.x * 26.0), floor(q.y / 0.42)) + floor(seed * 90.0) + unit;
        vec3 goods = 0.3 + 0.45 * vec3(hash21(shelf), hash21(shelf + 7.0), hash21(shelf + 13.0));
        float stock = step(0.3, hash21(shelf + 21.0)) * step(q.y, 1.9) * step(0.2, fract(q.y / 0.42));
        vec3 inside = mix(vec3(0.15, 0.16, 0.17), goods, stock * 0.5 * (1.0 - smoothstep(0.02, 0.09, w.x)));
        float gleam = smoothstep(0.35, 0.5, fract(q.x * 0.9 + q.y * 0.32 + seed)) * smoothstep(0.75, 0.6, fract(q.x * 0.9 + q.y * 0.32 + seed));
        float shut = 0.0;
        if (max(fresh, old) > 0.5) {
          // Adı bilinmeyen dükkân: soluk raflar, buzlu cam ya da inik kepenk
          float trade = hash21(vec2(unit + 9.0, seed * 37.0));
          inside = mix(vec3(0.42, 0.41, 0.39), goods * 0.5 + 0.28, stock * 0.4 * (1.0 - smoothstep(0.02, 0.09, w.x)));
          inside = mix(inside, vec3(0.6, 0.63, 0.64) * (0.94 + 0.06 * step(0.5, fract(q.y * 8.0))), step(0.52, trade) * step(q.y, 1.7));
          shut = step(0.8, trade);
          inside = mix(inside, vec3(0.63, 0.65, 0.66) * (0.8 + 0.2 * smoothstep(0.0, 0.5, fract(q.y * 9.0))), shut);
          bar *= 1.0 - shut; gleam *= 1.0 - shut; pane2 *= 1.0 - shut * 0.18;
          tone = mix(tone, vec3(0.5, 0.5, 0.49), 0.35);
        }
        front = mix(tone * 0.7, mix(inside, uHorizon, 0.16 + 0.16 * gleam) * (1.0 - bar * 0.5), pane2);
        float board = inner * smoothstep(2.62 - aa.y, 2.62 + aa.y, q.y) * (1.0 - smoothstep(3.36 - aa.y, 3.36 + aa.y, q.y));
        front = mix(front, tone, board);
        // Çizgili tente bazı dükkânlarda
        float cloth = step(0.62, hash21(vec2(unit, seed * 7.0))) * inner * step(2.2, q.y) * step(q.y, 2.62 - 0.03 * step(0.5, fract(q.x * 14.0)));
        front = mix(front, mix(tone, vec3(0.95), step(0.5, fract(q.x * 14.0))), cloth);
        shine = max(board * 0.75, pane2 * 0.8) * step(hash21(vec2(unit, seed * 5.0)), 0.3 + uLit * 1.3) * (1.0 - shut);
        glow = mix(vec3(0.98, 0.82, 0.56) * mix(0.92, 0.4 + goods.r * 0.7, stock * 0.6), tone * 1.15 + 0.1, board);
        if (max(fresh, old) > 0.5) glow = mix(inside * vec3(1.5, 1.3, 1.0) * (0.75 + 0.35 * smoothstep(0.4, 2.4, q.y)), tone * 0.8, board);
      } else {
        float entry = step(0.6 + 0.22 * fresh + 0.1 * old, hash21(vec2(id.x, seed * 31.0)));
        vec2 d = abs(vec2((f.x - 0.5) * 3.0, vUv.y - 1.15));
        float door = entry * (1.0 - smoothstep(0.62, 0.62 + aa.x * 6.0, d.x)) * (1.0 - smoothstep(1.15, 1.15 + aa.y, d.y));
        float leaf = entry * (1.0 - smoothstep(0.52, 0.52 + aa.x * 6.0, d.x)) * (1.0 - smoothstep(1.05, 1.05 + aa.y, d.y));
        front = mix(base, vec3(0.92, 0.9, 0.86), door);
        if (fresh > 0.5) {
          // Zemin kat: taş kaplama ve pencerede demir parmaklık
          vec2 slab = vec2(vUv.x / 0.9 + 0.5 * floor(vUv.y / 0.45), vUv.y / 0.45);
          float joint = max(step(fract(slab.x), 0.03), step(fract(slab.y), 0.06));
          vec3 stone = mix(vec3(0.62, 0.57, 0.5), vec3(0.46, 0.45, 0.44), step(0.5, fract(seed * 31.0))) * (0.9 + 0.16 * hash21(floor(slab) + seed)) * (1.0 - 0.25 * joint);
          front = mix(front, stone, step(vUv.y, 0.92) * (1.0 - door));
          float grille = max(step(fract(f.x * 24.0), 0.12), step(fract(f.y * 7.0), 0.07)) * window * step(0.16, column);
          front = mix(front, vec3(0.16, 0.17, 0.18), grille * (1.0 - door) * (1.0 - smoothstep(0.02, 0.06, w.x)));
        }
        front = mix(front, mix(vec3(0.27, 0.2, 0.15), vec3(0.18, 0.27, 0.3), step(0.5, seed)) * (0.8 + 0.3 * step(1.4, vUv.y)), leaf);
        shine = bright * (1.0 - door);
      }
      // Su basmanı
      front = mix(front, vec3(0.5, 0.48, 0.45), (1.0 - smoothstep(0.32 - aa.y, 0.32 + aa.y, vUv.y)) * 0.75);
      base = mix(base, front, close);
      bright = mix(bright, shine, close);
    }
#endif
#ifdef DRIVE
  } else if (vKind > 8.5) {
    // Cam kule: kat araları koyu bant, her paneli göğü biraz başka yansıtır
    vec2 cell = vec2(vUv.x / 1.5, vUv.y / 3.05); vec2 id = floor(cell), f = fract(cell); vec2 w = fwidth(cell);
    float detail = 1.0 - smoothstep(0.25, 0.8, max(w.x, w.y));
    float mullion = max(step(f.x, 0.05), step(f.y, 0.035)) * detail;
    float spandrel = step(f.y, 0.26);
    vec3 v = normalize(uEye - vWorld); vec3 r = reflect(-v, n);
    float tone = hash21(id + floor(seed * 71.0));
    vec3 sky = mix(uHorizon, uZenith, clamp(r.z * 1.2 + 0.18 + (tone - 0.5) * 0.12 * detail, 0.0, 1.0));
    sky = mix(sky, uHorizon * 0.62, smoothstep(0.0, 26.0, 22.0 - vWorld.z) * 0.7);
    float graze = 0.38 + 0.5 * pow(1.0 - abs(dot(n, v)), 3.0);
    vec3 panel = mix(vTint.rgb * (0.8 + 0.18 * tone), sky, graze);
    base = mix(panel, vTint.rgb * 0.62, spandrel * 0.55 * mix(0.6, 1.0, detail));
    base = mix(base, vec3(0.5, 0.53, 0.55), mullion * 0.6);
    // Mesai geç biter: ışıklar kat kat yanar
    float on = step(hash21(vec2(floor(id.x / 5.0), id.y) + seed * 19.0), 0.1 + uLit * 0.42);
    glow = mix(vec3(1.0, 0.9, 0.72), vec3(0.82, 0.92, 1.0), step(0.6, hash21(vec2(id.y, seed)))) * (0.7 + 0.3 * tone);
    bright = on * (1.0 - spandrel) * (1.0 - mullion) * mix(0.45, 0.85, detail);
  } else if (vKind > 5.5 && vKind < 6.5) {
    // Cami: kemerli yüksek pencereler, vitraylı
    vec2 cell = vec2(vUv.x / 3.0, vUv.y / 6.4);
    vec2 f = fract(cell); vec2 w = fwidth(cell);
    float detail = 1.0 - smoothstep(0.2, 0.6, max(w.x, w.y));
    vec2 at = vec2((f.x - 0.5) * 3.0, vUv.y - 3.6);
    float arch = max(abs(at.x) - 0.62, at.y > 0.0 ? length(at) - 0.62 : -(at.y + 1.9));
    float aa = max(fwidth(arch), 0.004);
    float pane = (1.0 - smoothstep(-aa, aa, arch)) * detail;
    float rim = (1.0 - smoothstep(0.13 - aa, 0.13 + aa, arch)) * detail - pane;
    float lattice = max(step(fract(at.x * 3.2), 0.12), step(fract(at.y * 3.2), 0.12));
    vec3 stain = mix(vec3(0.2, 0.36, 0.48), vec3(0.55, 0.32, 0.22), step(0.72, hash21(floor(at * 3.2))));
    base = mix(base, vec3(0.72, 0.68, 0.6), rim * 0.8);
    base = mix(base, mix(stain, vec3(0.8), lattice * 0.7), pane);
    base *= 0.86 + 0.14 * smoothstep(0.0, 3.0, vWorld.z);
    glow = vec3(1.0, 0.8, 0.46) * mix(0.75, 1.0, 1.0 - lattice); bright = pane * step(0.1, uLit);
#endif
  } else if (vKind < 1.5) {
    // Kiremit: eğim boyunca ince sıralar
    float slope = dot(vWorld.xy, normalize(n.xy + 1e-4));
    float rows = sin(slope * 7.0);
    float d = 1.0 - smoothstep(0.35, 1.0, fwidth(slope * 7.0) / 3.1416);
    base *= 1.0 + rows * 0.055 * d;
    base *= 0.96 + 0.08 * hash21(floor(vWorld.xy * 0.6));
  } else if (vKind < 2.5) {
    base *= 0.97 + 0.06 * vnoise(vWorld.xy * 0.35);
  }

  base = mix(base, vec3(0.95, 0.975, 1.0), uSnow * smoothstep(0.35, 0.8, n.z) * 0.92);
  // Alçak güneş cepheleri altınla yıkar.
  vec3 light = uAmbient * (0.76 + 0.24 * n.z) + uSunColor * direct * (0.62 + uGolden * 0.75 * (1.0 - up0));
  // Gece göz rengi az seçer: kiremit ay ışığında maviye çalar.
  base = mix(base, vec3(dot(base, vec3(0.35, 0.45, 0.2))) * vec3(0.82, 0.95, 1.18), uNight * 0.62);
  vec3 color = base * light;
  // Sokak lambalarının duvarların dibine vuran ışığı
  color += base * vec3(1.0, 0.6, 0.26) * exp(-vWorld.z / 5.5) * uNight * uLit * 1.15 * (1.0 - up);
  color = mix(color, glow, clamp(bright, 0.0, 1.0) * dim);
#ifdef DRIVE
  // Araba sürerken: far ışığı ve ufka karışan pus
  color += beam(base, vWorld, n);
  // Güneş vuran açık cephe beyaza yanmaz.
  color /= 1.0 + max(max(color.r, max(color.g, color.b)) - 0.84, 0.0);
  color = hazed(color, vWorld, uEye, uHorizon, uSun, uSunColor);
#else
  float away = distance(vWorld.xy, uCenter) / uReach;
  color = mix(color, uFog, smoothstep(0.42, 1.0, away) * 0.72);
#endif
  gl_FragColor = vec4(color, 1.0);
}`;

/** Her şeyin gölgesi: aynı geometri güneşin tersine yere yatırılır. */
export const SHADOW_VERTEX = `
attribute vec4 aTint;
uniform vec2 uShift;
varying float vFade;
${GROW}
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  float z = world.z * growth(world.xy, aTint.a);
  vFade = 1.0 - smoothstep(uReach * 0.4, uReach * 0.75, distance(world.xy, uCenter));
  gl_Position = projectionMatrix * viewMatrix * vec4(world.xy + uShift * z, 0.0, 1.0);
}`;
export const SHADOW_FRAGMENT = `
uniform float uShadow; varying float vFade;
void main() { if (vFade < 0.02) discard; gl_FragColor = vec4(0.10, 0.16, 0.27, uShadow * vFade); }`;

/** Karşı kıyının puslu sırtı: binalar inene kadar camiler suyun üstünde yüzmesin. */
export const RIDGE_VERTEX = `
attribute vec2 aTop; varying float vUp; varying float vEdge;
void main() { vUp = aTop.x; vEdge = aTop.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const RIDGE_FRAGMENT = `
varying float vUp; varying float vEdge; uniform vec3 uHorizon, uZenith; uniform float uShow, uNight;
void main() {
  vec3 color = mix(uHorizon, uZenith * 0.72, 0.5 - 0.16 * vUp);
  gl_FragColor = vec4(color, uShow * vEdge * smoothstep(1.0, 0.82, vUp) * 0.96);
}`;

/** Binanın dibindeki yumuşak karanlık: duvardan sokağa doğru söner. */
export const SKIRT_VERTEX = `
attribute float aDark; varying float vDark;
${GROW}
void main() {
  vec4 world = modelMatrix * vec4(position.xy, 0.0, 1.0);
  vDark = aDark * growth(world.xy, 0.5) * (1.0 - smoothstep(uReach * 0.5, uReach * 0.8, distance(world.xy, uCenter)));
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const SKIRT_FRAGMENT = `
uniform float uNight; varying float vDark;
void main() { gl_FragColor = vec4(mix(vec3(0.2, 0.15, 0.17), vec3(0.01, 0.02, 0.05), uNight), vDark * vDark * mix(0.5, 0.62, uNight)); }`;

/** Köprünün suya uzayan ışığı: halatların renginde, bakana doğru. */
export const SPAN_VERTEX = `
attribute vec2 aEdge; attribute vec2 aIn; uniform vec3 uEye; uniform float uLong;
varying vec2 vEdge; varying float vFacing;
void main() {
  vec4 root = modelMatrix * vec4(position.xy, 0.0, 1.0);
  vec2 side = normalize((modelMatrix * vec4(aIn, 0.0, 0.0)).xy);
  vec2 toEye = normalize(uEye.xy - root.xy);
  vFacing = smoothstep(0.05, 0.5, dot(side, toEye));
  vEdge = aEdge;
  gl_Position = projectionMatrix * viewMatrix * vec4(root.xy + normalize(mix(side, toEye, 0.8)) * aEdge.y * uLong, 0.0, 1.0);
}`;
export const SPAN_FRAGMENT = `
varying vec2 vEdge; varying float vFacing; uniform float uTime, uNight; uniform vec3 uTone;
${NOISE}
void main() {
  float ease = 1.0 - vEdge.y;
  float column = pow(vnoise(vec2(vEdge.x * 46.0, 5.0)), 2.0) + 0.7 * smoothstep(0.05, 0.0, abs(abs(vEdge.x) - 0.9));
  float shimmer = 0.45 + 0.55 * sin(vEdge.y * 46.0 - uTime * 2.0 + vnoise(vec2(vEdge.x * 90.0, 1.0)) * 16.0);
  float a = column * shimmer * pow(ease, 1.5) * vFacing * uNight * 0.85;
  gl_FragColor = vec4(mix(uTone, vec3(1.0, 0.8, 0.5), smoothstep(0.8, 0.95, abs(vEdge.x))) * a, a * 0.4);
}`;

/** Simge yapıların gölgesi: ölçek ve dönüş modelin kendisinden gelir. */
export const PLAIN_SHADOW_VERTEX = `
uniform vec2 uShift; varying float vFade;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFade = 1.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(world.xy + uShift * max(0.0, world.z), 0.0, 1.0);
}`;

const TREE_PLACE = `
attribute vec4 aTree; uniform float uTime, uWind;
${GROW}
vec4 treeWorld(out float seed) {
  seed = fract(aTree.x * 0.137 + aTree.y * 0.071);
  vec4 root = modelMatrix * vec4(aTree.xy, 0.0, 1.0);
  float g = growth(root.xy, seed) * aTree.z;
  vec3 p = position * g;
  p.xy += p.z * 0.035 * uWind * vec2(sin(uTime * 1.3 + seed * 40.0), cos(uTime * 1.1 + seed * 31.0));
  return vec4(root.xyz + p, 1.0);
}`;
export const TREE_VERTEX = `
varying vec3 vNormal; varying vec3 vColor; varying vec3 vWorld; varying float vSeed;
${TREE_PLACE}
void main() {
  float seed; vec4 world = treeWorld(seed);
  vNormal = normal; vColor = color; vWorld = world.xyz; vSeed = seed;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const TREE_FRAGMENT = `
varying vec3 vNormal; varying vec3 vColor; varying vec3 vWorld; varying float vSeed;
uniform vec3 uSun, uSunColor, uAmbient, uFog; uniform float uNight, uSnow, uReach; uniform vec2 uCenter;
void main() {
  vec3 n = normalize(vNormal);
  vec3 base = vColor * (0.9 + 0.22 * vSeed);
  base = mix(base, base * vec3(1.12, 1.0, 0.78), step(0.72, vSeed) * 0.6);
  base = mix(base, vec3(0.94, 0.97, 1.0), uSnow * smoothstep(0.2, 0.7, n.z) * 0.85);
  vec3 color = base * (uAmbient * (0.72 + 0.28 * n.z) + uSunColor * max(dot(n, uSun), 0.0) * 0.6);
  color = mix(color, color * vec3(0.45, 0.58, 0.8), uNight * 0.6);
  color = mix(color, uFog, smoothstep(0.42, 1.0, distance(vWorld.xy, uCenter) / uReach) * 0.72);
  gl_FragColor = vec4(color, 1.0);
}`;
export const TREE_SHADOW_VERTEX = `
uniform vec2 uShift; varying float vFade;
${TREE_PLACE}
void main() {
  float seed; vec4 world = treeWorld(seed);
  vFade = 1.0 - smoothstep(uReach * 0.4, uReach * 0.75, distance(world.xy, uCenter));
  gl_Position = projectionMatrix * viewMatrix * vec4(world.xy + uShift * world.z, 0.0, 1.0);
}`;

export const LAMP_VERTEX = `
uniform float uSize, uReach; uniform vec2 uCenter; varying float vFade;
void main() {
  vec4 world = modelMatrix * vec4(position.xy, 7.0, 1.0);
  vFade = 1.0 - smoothstep(uReach * 0.6, uReach, distance(world.xy, uCenter));
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_PointSize = uSize;
}`;
export const LAMP_FRAGMENT = `
uniform float uLamp; varying float vFade;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.4) * 0.5 + smoothstep(0.24, 0.08, d) * 0.8;
  gl_FragColor = vec4(vec3(1.0, 0.76, 0.42) * a * uLamp * vFade, a * uLamp * vFade);
}`;

const FADE = `
uniform vec2 uCenter; uniform float uNear, uFar;
// Yakın karolar uzaklaştıkça söner, yerini kaba karolar alır.
float fade(vec2 world) { float d = distance(world, uCenter); return uFar < 0.0 ? smoothstep(uNear * 0.62, uNear, d) : 1.0 - smoothstep(uNear * 0.62, uNear, d); }`;

export const WATER_VERTEX = `
varying vec2 vWorld;
void main() { vec4 world = modelMatrix * vec4(position.xy, 0.0, 1.0); vWorld = world.xy; gl_Position = projectionMatrix * viewMatrix * world; }`;

export const WATER_FRAGMENT = `
varying vec2 vWorld;
uniform vec3 uWater, uSun, uSunColor, uZenith, uHorizon, uEye, uMoon; uniform float uTime, uMpp, uNight, uWind, uGlint, uMoonlight, uHaze;
${NOISE}
${FADE}
// Dalga boyu ekranda sabit kalır: iki komşu oktav arasında kayarak geçilir.
float swell(vec2 p, float t) {
  return vnoise(p * vec2(1.0, 0.62) + vec2(t * 0.55, t * 0.21)) * 0.55
       + vnoise(p * vec2(1.9, 1.25) - vec2(t * 0.32, t * 0.5) + 17.0) * 0.3
       + vnoise(p * 4.3 + vec2(-t * 0.6, t * 0.44) + 41.0) * 0.13
       + vnoise(p * 9.1 + vec2(t * 0.9, -t * 0.7) + 73.0) * 0.06;
}
void main() {
  float a = fade(vWorld);
  if (a < 0.004) discard;
  float level = log2(max(uMpp, 0.05)) + 4.15;
  float o = floor(level), k = fract(level);
  float s1 = exp2(o), s2 = exp2(o + 1.0);
  float e = 0.08;
  vec2 p1 = vWorld / s1, p2 = vWorld / s2;
  float t = uTime * 0.9;
  float h = mix(swell(p1, t), swell(p2, t), k);
  float hx = mix(swell(p1 + vec2(e, 0.0), t), swell(p2 + vec2(e, 0.0), t), k);
  float hy = mix(swell(p1 + vec2(0.0, e), t), swell(p2 + vec2(0.0, e), t), k);
  float rough = 0.36 + uWind * 0.4;
  vec3 n = normalize(vec3((h - hx) / e * rough, (h - hy) / e * rough, 1.0));
  vec3 v = normalize(uEye - vec3(vWorld, 0.0));
  vec3 r = reflect(-v, n);
  float fresnel = 0.035 + 0.965 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 sky = mix(uHorizon, uZenith, clamp(r.z * 1.25, 0.0, 1.0));
  vec3 body = uWater * (0.9 + 0.22 * h);
  // Geniş akıntı lekeleri: Boğaz tek renk değildir
  body *= 0.955 + 0.09 * vnoise(vWorld / (s1 * 26.0) + uTime * 0.012);
  vec3 color = mix(body, sky, clamp(fresnel * 1.5 + 0.05, 0.0, 0.85));
  float hit = max(dot(r, uSun), 0.0);
  color += uSunColor * (pow(hit, 340.0) * 1.1 + pow(hit, 24.0) * 0.17) * uGlint;
  // Ayın denizdeki izi: bakana uzanan, dalgada kırılan yol
  float moon = max(dot(normalize(reflect(-v, normalize(vec3(n.xy * 0.62, 1.0)))), uMoon), 0.0);
  color += vec3(0.78, 0.86, 1.0) * (pow(moon, 900.0) * 1.5 + pow(moon, 90.0) * 0.32 + pow(moon, 14.0) * 0.05) * uMoonlight;
  // Ufukta deniz ile gök arasında çizgi kalmaz.
  color = mix(color, uHorizon, smoothstep(2600.0, 15000.0, distance(vWorld, uEye.xy)) * uHaze);
  gl_FragColor = vec4(color, a);
}`;

export const SHORE_VERTEX = `
attribute vec2 aIn; attribute vec2 aEdge;
uniform float uWide, uNight, uTilt; uniform vec3 uEye; varying float vK, vAlong, vFacing; varying vec2 vWorld;
void main() {
  vec4 root = modelMatrix * vec4(position.xy, 0.0, 1.0);
  // Gece ışık suda bakana doğru uzar; gündüz köpük kıyıya paraleldir.
  vec2 toEye = normalize(uEye.xy - root.xy);
  float turn = uNight * uTilt;
  vec2 dir = normalize(mix(aIn, toEye, turn) + 1e-5);
  vFacing = mix(1.0, smoothstep(0.02, 0.5, dot(aIn, toEye)), turn);
  vec4 world = vec4(root.xy + dir * aEdge.x * uWide * mix(1.0, 3.4, turn), 0.0, 1.0);
  vK = aEdge.x; vAlong = aEdge.y; vWorld = world.xy;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const SHORE_FRAGMENT = `
varying float vK, vAlong, vFacing; varying vec2 vWorld;
uniform float uTime, uMpp, uNight, uLit, uSnow; uniform vec3 uHorizon;
${NOISE}
${FADE}
void main() {
  float a = fade(vWorld);
  float ease = 1.0 - vK;
  // Gündüz: sığ su ve kıyıya vuran iki sıra köpük
  float ripple = vnoise(vec2(vAlong / (uMpp * 16.0), uTime * 0.25)) * 0.12;
  float beat = fract(uTime * 0.09);
  float line1 = smoothstep(0.045, 0.0, abs(vK - 0.05 - ripple * 0.6));
  float line2 = smoothstep(0.05, 0.0, abs(vK - 0.1 - beat * 0.24 - ripple)) * (1.0 - beat) * beat * 3.2;
  float foam = (line1 * 0.75 + line2 * 0.8) * (0.45 + 0.75 * vnoise(vec2(vAlong / (uMpp * 7.0), uTime * 0.35 + vK * 6.0)));
  vec4 day = vec4(mix(vec3(0.77, 0.92, 0.9), uHorizon, 0.18), ease * ease * 0.5);
  day = mix(day, vec4(1.0, 1.0, 1.0, 0.95), clamp(foam, 0.0, 1.0));
  // Gece: kıyı ışıklarının suya uzayan yansıması
  float column = pow(vnoise(vec2(vAlong / (uMpp * 7.0), 3.0)), 3.2) * (0.15 + 1.25 * vnoise(vec2(vAlong / 420.0, 9.0)));
  float shimmer = 0.5 + 0.5 * sin(vK * 58.0 - uTime * 2.2 + vnoise(vec2(vAlong / (uMpp * 3.0), 1.0)) * 18.0);
  float hue = vnoise(vec2(vAlong / 260.0, 21.0));
  vec3 lamp = mix(vec3(1.0, 0.58, 0.2), vec3(1.0, 0.82, 0.54), column);
  lamp = mix(lamp, vec3(0.62, 0.84, 1.0), smoothstep(0.72, 0.8, hue));
  lamp = mix(lamp, vec3(1.0, 0.36, 0.28), smoothstep(0.24, 0.18, hue));
  vec4 night = vec4(lamp, column * shimmer * pow(ease, 1.35) * 2.7 * (0.3 + uLit) * vFacing);
  // Uzaktan bakınca şeritler benek benek görünür; orada söner.
  night.a *= 1.0 - smoothstep(6.0, 13.0, uMpp);
  vec4 color = mix(day, night, smoothstep(0.35, 0.85, uNight));
  gl_FragColor = vec4(color.rgb, clamp(color.a, 0.0, 1.0) * a);
}`;

export const SCREEN_VERTEX = "varying vec2 vNdc; void main() { vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Ufkun üstü: renk geçişi, güneş veya ay, bulutlar, yıldızlar. */
export const SKY_FRAGMENT = `
varying vec2 vNdc;
uniform float uHorizonY, uAspect, uNight, uCloud, uTime, uTurn, uPhase, uMoonlight, uStars; uniform vec2 uDisc; uniform vec3 uZenith, uHorizon, uSunColor, uFog;
${NOISE}
void main() {
  float y = vNdc.y - uHorizonY;
  if (y < -0.12) discard;
  float up = clamp(y / 0.9, 0.0, 1.0);
  vec3 color = mix(uHorizon, uZenith, pow(up, 0.62));
  vec2 p = vec2(vNdc.x * uAspect, vNdc.y);
  float d = distance(p, vec2(uDisc.x * uAspect, uDisc.y));
  float disc = smoothstep(0.052, 0.046, d);
  // Ayın evresi: aydınlık yarının sınırı yarım elips
  vec2 face = (p - vec2(uDisc.x * uAspect, uDisc.y)) / 0.047;
  float limb = sqrt(max(0.0, 1.0 - face.y * face.y)) * cos(uPhase * 6.2832);
  float side = uPhase < 0.5 ? face.x - limb : -face.x - limb;
  float crescent = disc * smoothstep(-0.1, 0.12, side) * (0.86 + 0.14 * vnoise(face * 2.4 + 3.0));
  color += uSunColor * (exp(-d * 5.5) * 0.5 + exp(-d * 1.8) * 0.16) * (1.0 - uNight);
  color += vec3(0.62, 0.74, 1.0) * (exp(-d * 9.0) * 0.42 + exp(-d * 2.4) * 0.14) * uMoonlight;
  // Güneş suya değil, ufkun ardına iner.
  float above = smoothstep(-0.002, 0.004, y);
  color = mix(color, mix(vec3(1.0, 0.965, 0.85), vec3(1.0, 0.98, 0.93), uNight), mix(disc, crescent, uNight) * above * (1.0 - uCloud * 0.85));
  vec2 sky = vec2(vNdc.x * uAspect * 1.4 + uTurn * 5.0, y * 5.5);
  // Yıldızlar ekran oranından bağımsız, yuvarlak ve göz kırpan noktalar
  vec2 grid = mat2(0.86, 0.5, -0.5, 0.86) * vec2(p.x + uTurn * 1.6, vNdc.y) * 26.0;
  float pick = hash21(floor(grid));
  float dot2 = smoothstep(0.1 + pick * 0.05, 0.0, length(fract(grid) - 0.5 + (vec2(hash21(floor(grid) + 3.0), hash21(floor(grid) + 11.0)) - 0.5) * 0.78));
  float stars = step(0.86, pick) * (0.35 + 0.65 * hash21(floor(grid) + 5.0)) * dot2 * smoothstep(0.02, 0.22, y);
  color += stars * uStars * (1.0 - uCloud) * (0.65 + 0.35 * sin(uTime * 2.0 + pick * 900.0));
  float c = vnoise(vec2(sky.x * 1.3 + uTime * 0.006, sky.y * 1.9)) * 0.55 + vnoise(vec2(sky.x * 3.1 + uTime * 0.011, sky.y * 4.2) + 7.0) * 0.3 + vnoise(sky * vec2(7.0, 9.0)) * 0.15;
  float cover = smoothstep(0.66 - uCloud * 0.36, 0.9 - uCloud * 0.28, c) * smoothstep(0.0, 0.16, y);
  vec3 cloud = mix(mix(uHorizon, vec3(1.0), 0.5 - uCloud * 0.42), uSunColor, 0.22 - uCloud * 0.16) * (0.25 + (0.75 - uCloud * 0.12) * (1.0 - uNight));
  color = mix(color, cloud, cover * 0.8);
  gl_FragColor = vec4(color, smoothstep(-0.12, 0.012, y));
}`;

/** Altın saat tülü: güneşin olduğu yan sıcak, karşısı mor. */
export const GRADE_FRAGMENT = `
varying vec2 vNdc; uniform vec3 uGrade; uniform float uAmount, uAspect; uniform vec2 uToward, uDisc;
void main() {
  float side = clamp(dot(vNdc, uToward) * 0.5 + 0.5, 0.0, 1.0);
  vec3 color = mix(vec3(0.42, 0.32, 0.62), uGrade, 0.25 + 0.75 * side);
  float edge = dot(vNdc, vNdc) * 0.05;
  float clear = smoothstep(0.03, 0.42, distance(vNdc * vec2(uAspect, 1.0), uDisc * vec2(uAspect, 1.0)));
  gl_FragColor = vec4(color, (uAmount * (0.62 + 0.55 * side) + edge * uAmount) * clear);
}`;

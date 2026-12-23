/** Simge yapıların modelleri. Ölçüler gerçeğe yakın, ayrıntılar oyuncak sadeliğinde. */
import type { BufferGeometry } from "three";
import { Kit } from "./kit";
import type { Landmark } from "./places";
import { SIGHT_BUILDERS } from "./sights3d";
import { type Span, TURN } from "./spans";

type Spot = [lon: number, lat: number];

const STONE = "#e3cfa6";
const STONE_DARK = "#c9b184";
const LEAD = "#7f99a6";
const LEAD_DARK = "#698390";
const GOLD = "#e6b23a";
const GLASS = "#2c4350";
const WHITE = "#f4f1e8";

/** Yapının merkezine göre metre; `turn` yapının ekseni. */
function local(center: Landmark, turn: number, [lon, lat]: Spot): [number, number] {
  const x = (lon - center.lon) * 111320 * Math.cos((center.lat * Math.PI) / 180);
  const y = (lat - center.lat) * 111050;
  const a = (-turn * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}

export function minaret(kit: Kit, x: number, y: number, h: number, r: number, balconies = 2, color = STONE) {
  kit.box(color, [x, y, 0], [r * 3, r * 3, h * 0.2]);
  kit.tube(color, [x, y, h * 0.2], r * 1.05, r * 0.92, h * 0.62, 10);
  for (let i = 0; i < balconies; i++) {
    const z = h * (0.82 - i * 0.2);
    kit.tube(STONE_DARK, [x, y, z - 1.2], r, r * 1.9, 1.3, 10);
    kit.tube(color, [x, y, z + 0.1], r * 1.9, r * 1.9, 1, 10);
  }
  kit.tube(color, [x, y, h * 0.82], r * 0.8, r * 0.78, h * 0.05, 10);
  kit.cone(LEAD_DARK, [x, y, h * 0.87], r * 1.1, h * 0.12, 10);
  kit.cone(GOLD, [x, y, h * 0.985], r * 0.28, h * 0.035, 5);
}

/** Klasik Osmanlı camisi: ana kubbe, dört yarım kubbe, köşe kubbeleri ve revaklı avlu. */
export function mosque(
  kit: Kit,
  o: { r: number; wall: string; walls: number; dome: number; court: number; minarets: [number, number, number][]; mr: number; balconies: number },
) {
  const { r, wall } = o;
  const w = r * 3.5;
  kit.box(wall, [0, 0, 0], [w, w, o.walls]);
  kit.box(STONE_DARK, [0, 0, o.walls], [w * 1.02, w * 1.02, 0.8]);
  for (const s of [-1, 1]) for (let i = -2; i <= 2; i++) {
    kit.box(GLASS, [i * w * 0.18, s * (w / 2 + 0.06), o.walls * 0.45], [w * 0.07, 0.2, o.walls * 0.36]);
    kit.box(GLASS, [s * (w / 2 + 0.06), i * w * 0.18, o.walls * 0.45], [0.2, w * 0.07, o.walls * 0.36]);
  }
  const drum = o.dome - r * 0.72;
  kit.box(wall, [0, 0, o.walls], [r * 2.15, r * 2.15, (drum - o.walls) * 0.72]);
  kit.tube(wall, [0, 0, o.walls + (drum - o.walls) * 0.72], r * 1.06, r * 1.02, (drum - o.walls) * 0.28 + 0.4, 24);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    kit.box(GLASS, [Math.cos(a) * r * 1.04, Math.sin(a) * r * 1.04, drum - (drum - o.walls) * 0.2], [0.7, 0.7, (drum - o.walls) * 0.17]);
  }
  kit.dome(LEAD, [0, 0, drum + 0.3], r, 0.72, 24);
  kit.cone(GOLD, [0, 0, o.dome - 0.2], r * 0.05, r * 0.36, 6);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    kit.dome(LEAD, [x * r * 0.98, y * r * 0.98, o.walls + 0.6], r * 0.74, 0.78, 18);
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    kit.tube(wall, [x * r * 1.32, y * r * 1.32, o.walls], r * 0.3, r * 0.3, r * 0.16, 12);
    kit.dome(LEAD, [x * r * 1.32, y * r * 1.32, o.walls + r * 0.16], r * 0.32, 0.8, 12);
  }
  if (o.court) {
    const [cx, h] = [-w / 2 - o.court / 2, o.walls * 0.5];
    for (const y of [-1, 1]) kit.box(wall, [cx, y * (w / 2 - 3), 0], [o.court, 6, h]);
    kit.box(wall, [cx - o.court / 2 + 3, 0, 0], [6, w, h]);
    const n = Math.round(o.court / 7);
    for (let i = 0; i < n; i++) for (const y of [-1, 1]) kit.dome(LEAD, [cx - o.court / 2 + 3 + (i * (o.court - 6)) / (n - 1), y * (w / 2 - 3), h], 2.9, 0.7, 10);
    for (let i = 1; i < 6; i++) kit.dome(LEAD, [cx - o.court / 2 + 3, -w / 2 + 3 + ((w - 6) * i) / 6, h], 2.9, 0.7, 10);
    kit.tube(STONE_DARK, [cx, 0, 0], 3.2, 3.2, 3.4, 6);
    kit.dome(LEAD, [cx, 0, 3.4], 3.4, 0.6, 6);
  }
  for (const [x, y, h] of o.minarets) minaret(kit, x, y, h, o.mr, o.balconies, wall);
}

/** Oval stadyum: dış duvar, çatı halkası, takım renginde tribün, çim. */
function stadium(kit: Kit, o: { a: number; b: number; h: number; wall: string; roof: string; seats: string[] }) {
  const n = 32;
  const at = (i: number, k: number, z: number): [number, number, number] => {
    const t = (i / n) * Math.PI * 2;
    // Süper elips: köşeleri yuvarlatılmış dikdörtgene yakın
    const c = Math.cos(t);
    const s = Math.sin(t);
    const p = 0.72;
    return [Math.sign(c) * Math.abs(c) ** p * o.a * k, Math.sign(s) * Math.abs(s) ** p * o.b * k, z];
  };
  for (let i = 0; i < n; i++) {
    const quad = (color: string, k0: number, z0: number, k1: number, z1: number) =>
      kit.faces(color, [[at(i, k0, z0), at(i + 1, k0, z0), at(i + 1, k1, z1), at(i, k1, z1)]]);
    quad(o.wall, 1, 0, 1.03, o.h * 0.9);
    quad(o.roof, 1.03, o.h * 0.9, 0.98, o.h);
    quad(o.roof, 0.98, o.h, 0.74, o.h * 0.94);
    quad("#5b666c", 0.76, o.h * 0.9, 0.98, o.h * 0.88);
    quad(o.seats[i % o.seats.length], 0.56, 1.5, 0.92, o.h * 0.72);
  }
  kit.box("#3f9b4b", [0, 0, 0.4], [o.a * 1.0, o.b * 0.92, 0.5]);
  for (const x of [-1, 0, 1]) kit.box("#eef6ee", [x * o.a * 0.47, 0, 0.92], [0.9, o.b * 0.84, 0.05]);
}

/** Asma köprü kulesi: iki ayak ve aralarında kirişler. */
const smoothRamp = (a: number, b: number, v: number) => {
  const x = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
function pylon(kit: Kit, x: number, h: number, deck: number, half: number, leg: number, color: string) {
  for (const s of [-1, 1]) kit.box(color, [x, s * (half + leg * 0.4), 0], [leg * 1.15, leg, h], [0.72, 0.8]);
  for (const z of [deck * 0.9, h * 0.7, h * 0.94]) if (z > 0) kit.box(color, [x, 0, z], [leg * 0.72, half * 2 + leg, leg * 0.7]);
}

/** `solo`: kartta tek başına duracak; uzaktaki ek yapılar çıkarılır ki asıl yapı büyük görünsün. */
export type Builder = (kit: Kit, l: Landmark, solo: boolean) => void;

const BUILDERS: Record<string, Builder> = {
  "galata-kulesi"(kit) {
    kit.tube(STONE_DARK, [0, 0, 0], 9.4, 8.6, 4, 20);
    kit.tube(STONE, [0, 0, 4], 8.4, 8, 32, 20);
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 10; i++) {
      const a = ((i + ring * 0.5) / 10) * Math.PI * 2;
      kit.box(GLASS, [Math.cos(a) * 8.1, Math.sin(a) * 8.1, 9 + ring * 8.5], [1, 1, 2.6]);
    }
    kit.tube(STONE_DARK, [0, 0, 36], 8.6, 9.2, 1.6, 20);
    kit.tube(STONE, [0, 0, 37.6], 8.2, 8.2, 6.4, 20);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      kit.box(GLASS, [Math.cos(a) * 8.1, Math.sin(a) * 8.1, 38.8], [1.3, 1.3, 3.8]);
    }
    kit.tube("#f1e4c6", [0, 0, 44], 9.7, 9.7, 1.3, 20);
    kit.tube(STONE, [0, 0, 45.3], 7.2, 7, 3.4, 20);
    kit.cone(LEAD_DARK, [0, 0, 48.5], 8.4, 12.5, 20);
    kit.cone(GOLD, [0, 0, 60.4], 0.7, 3.4, 6);
  },

  "kiz-kulesi"(kit) {
    kit.tube("#9c8f79", [0, 0, -0.5], 15.5, 14, 2, 14);
    kit.tube("#d9cdb4", [0, 0, 1.5], 13.6, 13.4, 0.6, 14);
    kit.box(WHITE, [-3, 0, 2], [15, 12, 6]);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) kit.box(GLASS, [-8.6 + i * 3.4, s * 6.05, 4], [1.4, 0.2, 2.2]);
    kit.extrude("#b5563c", [[-8.2, 0], [8.2, 0], [5, 3.2], [-5, 3.2]], 13, [-3, 0, 8]);
    kit.box(WHITE, [4.6, 0, 2], [7.6, 7.6, 17]);
    for (const z of [6, 11, 15]) for (const s of [-1, 1]) {
      kit.box(GLASS, [4.6, s * 3.85, z], [1.6, 0.2, 2.4]);
      kit.box(GLASS, [4.6 + s * 3.85, 0, z], [0.2, 1.6, 2.4]);
    }
    kit.box("#d9cdb4", [4.6, 0, 19], [10, 10, 0.9]);
    kit.box(WHITE, [4.6, 0, 19.9], [5.8, 5.8, 4]);
    kit.dome(LEAD_DARK, [4.6, 0, 23.9], 3.9, 1.05, 12);
    kit.rod("#dfe5e6", [4.6, 0, 27], [4.6, 0, 36], 0.28);
    kit.box("#e30a17", [6.9, 0, 32.6], [4.4, 0.2, 2.9]);
  },

  ayasofya(kit, l) {
    const wall = "#d99d84";
    kit.box(wall, [0, 0, 0], [78, 68, 22]);
    kit.box("#c58a72", [-46, 0, 0], [16, 62, 14]);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      kit.box("#c58a72", [x * 14, y * 31, 0], [10, 16, 34], [1, 0.8]);
    }
    kit.box(wall, [0, 0, 22], [38, 38, 15]);
    for (const x of [-1, 1]) {
      kit.dome(LEAD, [x * 18, 0, 22], 17, 0.9, 18);
      for (const y of [-1, 1]) kit.dome(LEAD, [x * 30, y * 13, 18], 9, 0.8, 12);
    }
    kit.tube(wall, [0, 0, 37], 18, 17.4, 5, 28);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      kit.box(GLASS, [Math.cos(a) * 17.6, Math.sin(a) * 17.6, 38], [1.2, 1.2, 3]);
    }
    kit.dome(LEAD, [0, 0, 41.6], 17.2, 0.78, 28);
    kit.cone(GOLD, [0, 0, 54.6], 0.8, 5, 6);
    const minarets: Spot[] = [[28.980832, 41.008565], [28.980267, 41.008064], [28.979772, 41.009086], [28.979303, 41.008539]];
    minarets.forEach((m, i) => minaret(kit, ...local(l, TURN.ayasofya, m), 72, i === 1 ? 2.1 : 2.5, 1, i === 1 ? "#cf8f77" : STONE));
  },

  "sultanahmet-camii"(kit, l) {
    const minarets: [number, number, number, number][] = [
      [28.976905, 41.005596, 64, 3], [28.977372, 41.005271, 64, 3], [28.976874, 41.004863, 64, 3],
      [28.976406, 41.005206, 64, 3], [28.975914, 41.005555, 54, 2], [28.976432, 41.005962, 54, 2],
    ];
    mosque(kit, {
      r: 12.5, wall: "#d8dcd6", walls: 19, dome: 43, court: 48, mr: 1.75, balconies: 3,
      minarets: minarets.map(([lon, lat, h]) => [...local(l, TURN["sultanahmet-camii"], [lon, lat]), h]),
    });
  },

  suleymaniye(kit, l) {
    const minarets: [number, number, number][] = [
      [28.963477, 41.016064, 76], [28.964089, 41.016482, 76], [28.963108, 41.016372, 56], [28.963722, 41.016789, 56],
    ];
    mosque(kit, {
      r: 14, wall: STONE, walls: 21, dome: 53, court: 44, mr: 1.9, balconies: 2,
      minarets: minarets.map(([lon, lat, h]) => [...local(l, TURN.suleymaniye, [lon, lat]), h]),
    });
  },

  "camlica-camii"(kit, l) {
    const minarets: [number, number, number][] = [
      [29.07029, 41.033621, 107], [29.071218, 41.033999, 107], [29.070753, 41.03464, 107],
      [29.069815, 41.034295, 107], [29.069422, 41.034892, 90], [29.070338, 41.035228, 90],
    ];
    mosque(kit, {
      r: 19, wall: "#ece9e0", walls: 28, dome: 72, court: 62, mr: 2.6, balconies: 3,
      minarets: minarets.map(([lon, lat, h]) => [...local(l, TURN["camlica-camii"], [lon, lat]), h]),
    });
  },

  "ortakoy-camii"(kit) {
    const wall = "#efe3cd";
    kit.box("#cfc3ab", [0, 0, 0], [36, 27, 1.6]);
    kit.box(wall, [5, 0, 1.6], [16, 16, 19], 0.97);
    for (const s of [-1, 1]) {
      for (let i = -1; i <= 1; i++) {
        kit.box(GLASS, [5 + i * 4.6, s * 8.02, 4.5], [2.4, 0.3, 11]);
        kit.box(GLASS, [5 + s * 8.02, i * 4.6, 4.5], [0.3, 2.4, 11]);
      }
      for (const y of [-1, 1]) {
        kit.tube(wall, [5 + s * 7.6, y * 7.6, 1.6], 1.5, 1.2, 22, 8);
        kit.dome(LEAD_DARK, [5 + s * 7.6, y * 7.6, 23.6], 1.5, 1.1, 8);
      }
    }
    kit.tube(wall, [5, 0, 20.4], 7.3, 7, 3.2, 18);
    kit.dome(LEAD, [5, 0, 23.4], 7, 0.95, 18);
    kit.cone(GOLD, [5, 0, 30], 0.4, 2.6, 6);
    kit.box(wall, [-9.5, 0, 1.6], [13, 20, 9]);
    kit.box(LEAD, [-9.5, 0, 10.6], [13.4, 20.4, 1.6], 0.72);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) kit.box(GLASS, [-13 + i * 3.6, s * 10.05, 4], [1.7, 0.2, 4.2]);
    for (const s of [-1, 1]) minaret(kit, -2.6, s * 10.6, 42, 1.15, 1, wall);
  },

  topkapi(kit, _l, solo) {
    kit.box("#e8dcc0", [0, 0, 0], [30, 24, 9]);
    for (let i = -1; i <= 1; i++) for (const y of [-1, 1]) kit.dome(LEAD, [i * 9, y * 6, 9], 4.6, 0.7, 12);
    kit.box("#efe6d0", [0, 0, 0], [8, 8, 26]);
    kit.box("#fbf7ea", [0, 0, 26], [7, 7, 7]);
    for (const s of [-1, 1]) {
      kit.box(GLASS, [0, s * 3.52, 27.5], [4.6, 0.1, 4.2]);
      kit.box(GLASS, [s * 3.52, 0, 27.5], [0.1, 4.6, 4.2]);
    }
    kit.cone(LEAD_DARK, [0, 0, 33], 5.6, 11, 8);
    kit.cone(GOLD, [0, 0, 43.4], 0.4, 2.4, 5);
    // Bâbüsselâm: iki külahlı kapı
    kit.at(solo ? -27 : -68, solo ? -13 : -38, 0, 0, () => {
      kit.box("#dccfae", [0, 0, 0], [8, 26, 10]);
      for (const s of [-1, 1]) {
        kit.tube("#dccfae", [0, s * 9, 0], 4.6, 4.2, 15, 8);
        kit.cone(LEAD_DARK, [0, s * 9, 15], 5.2, 9, 8);
      }
    });
    // Mutfak bacaları
    const far = solo ? -24 : -52;
    for (let i = 0; i < (solo ? 5 : 9); i++) {
      const x = (solo ? -12 : -34) + i * 9;
      kit.box("#e8dcc0", [x, far, 0], [8.6, 14, 8]);
      kit.dome(LEAD, [x, far, 8], 4, 0.7, 10);
      kit.cone("#f3ead3", [x, far - 5, 8], 2.2, 9, 8);
    }
  },

  "beyazit-kulesi"(kit) {
    kit.box(STONE, [0, 0, 0], [15, 15, 8]);
    kit.tube("#efe6d0", [0, 0, 8], 5.6, 4.4, 42, 16);
    let z = 50;
    for (const [r, h] of [[7.2, 7], [5.4, 6], [4.2, 5.4], [3.2, 5]]) {
      kit.tube(STONE_DARK, [0, 0, z], r, r * 1.08, 1, 12);
      kit.tube("#efe6d0", [0, 0, z + 1], r * 0.8, r * 0.76, h, 12);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        kit.box(GLASS, [Math.cos(a) * r * 0.76, Math.sin(a) * r * 0.76, z + 2.2], [0.9, 0.9, h * 0.5]);
      }
      z += h + 1;
    }
    kit.rod("#5d6a70", [0, 0, z], [0, 0, 87], 0.35);
  },

  "bozdogan-kemeri"(kit, _l, solo) {
    const n = solo ? 12 : 62;
    const [length, h] = [n * 9.5, 27];
    for (let i = 0; i <= n; i++) {
      const x = -length / 2 + (length * i) / n;
      const edge = solo ? 1 : Math.min(1, Math.min(i, n - i) / 9);
      const top = h * (0.38 + 0.62 * edge);
      kit.box(STONE_DARK, [x, 0, 0], [3.6, 7.6, top]);
      if (i === n) continue;
      const next = x + length / n / 2;
      kit.box(STONE, [next, 0, top - 2.6], [length / n, 6.8, 2.6]);
      if (top > 16) kit.box(STONE, [next, 0, top * 0.5], [length / n, 6.6, 2.2]);
      for (const s of [-1, 1]) for (const level of top > 16 ? [top * 0.5, top - 2.6] : [top - 2.6]) {
        kit.box(STONE, [x + s * 2.4, 0, level - 1.7], [1.6, 6.8, 1.8]);
      }
    }
  },

  "galata-koprusu"(kit, _l, solo) {
    const [half, w, z] = [solo ? 66 : 232, 42, 6.5];
    kit.box("#d3dbdc", [0, 0, z - 1.6], [half * 2, w, 1.6]);
    for (const s of [-1, 1]) {
      kit.box("#eef2f2", [0, s * (w / 2 - 2.5), z], [half * 2, 5, 0.35]);
      kit.box("#4e7f9b", [0, s * (w / 2 - 0.2), z + 0.35], [half * 2, 0.35, 1.1]);
    }
    for (let i = -7; i <= 7; i++) if (Math.abs(i) > 1 && Math.abs(i * 31) < half) kit.box("#a9b4b7", [i * 31, 0, -0.5], [4, w * 0.86, z - 1.2]);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      kit.box("#e7ecec", [x * 40, y * (w / 2 + 1.5), 0], [8, 7, 14]);
      kit.box("#4e7f9b", [x * 40, y * (w / 2 + 1.5), 14], [9, 8, 1.4], 0.7);
    }
  },

  "halic-koprusu"(kit) {
    const [z, w] = [13, 13];
    kit.box("#e6eaea", [0, 0, z - 2.4], [470, w, 2.4]);
    kit.box("#ffffff", [0, 0, z + 5.4], [96, w + 3, 0.7]);
    for (const x of [-90.5, 90.5]) {
      for (const s of [-1, 1]) kit.rod("#d8b765", [x, s * 2.6, z - 3], [x, s * 0.7, 65], 1.5, 8);
      kit.box("#b4bfc2", [x, 0, 0], [9, 11, z - 2.4]);
      for (let i = 1; i <= 7; i++) for (const d of [-1, 1]) {
        kit.rod("#f7f9f9", [x, 0, 64 - i * 3.2], [x + d * (80 - i * 9), 0, z], 0.32, 4);
      }
    }
    for (const x of [-210, -160, 160, 210]) kit.box("#b4bfc2", [x, 0, 0], [6, 9, z - 2.4]);
  },

  "cumhuriyet-aniti"(kit) {
    kit.tube("#9dbd8c", [0, 0, 0], 11.5, 11.5, 0.6, 24);
    kit.tube("#e9e4da", [0, 0, 0.6], 7.6, 7.6, 0.7, 20);
    kit.box("#cfa39a", [0, 0, 1.3], [5.4, 7, 2]);
    for (const s of [-1, 1]) kit.box("#cfa39a", [0, s * 2.7, 3.3], [4.2, 1.5, 6]);
    kit.box("#cfa39a", [0, 0, 8.6], [4.6, 7, 2.2]);
    kit.box("#e9e4da", [0, 0, 10.8], [5, 7.4, 0.6]);
    for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
      kit.tube("#5c4a33", [s * 1.4, i * 0.8, 3.3], 0.42, 0.32, 1.9, 6);
      kit.ball("#5c4a33", [s * 1.4, i * 0.8, 5.5], 0.34, 0);
    }
  },

  dolmabahce(kit, l, solo) {
    const wall = "#f3ecdc";
    const windows = (x: number, len: number, w: number, h: number) => {
      const n = Math.round(len / 7);
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) for (const z of [h * 0.16, h * 0.58]) {
        kit.box(GLASS, [x - len / 2 + (len * (i + 0.5)) / n, s * (w / 2 + 0.05), z], [2.6, 0.2, h * 0.24]);
      }
    };
    const wing = solo ? 40 : 118;
    for (const s of [-1, 1]) {
      const x = s * (25 + wing / 2);
      kit.box(wall, [x, 0, 0], [wing, 32, 17]);
      kit.box("#d9d0bb", [x, 0, 17], [wing + 1, 33, 1]);
      kit.box(LEAD, [x, 0, 18], [wing - 6, 27, 3], [0.96, 0.6]);
      windows(x, wing - 4, 32, 17);
      kit.box(wall, [s * (wing + 20), 0, 0], [14, 42, 19]);
      kit.box(LEAD, [s * (wing + 20), 0, 19], [14, 42, 3], 0.7);
    }
    kit.box(wall, [0, 0, 0], [48, 46, 27]);
    kit.box("#d9d0bb", [0, 0, 27], [49, 47, 1.2]);
    windows(0, 44, 46, 27);
    kit.box(LEAD, [0, 0, 28], [38, 36, 8], 0.56);
    for (const x of [-1, 1]) for (const y of [-1, 1]) kit.tube(wall, [x * 22, y * 21, 0], 2.6, 2.4, 29, 10);
    // Saat kulesi
    const [cx, cy] = solo ? [-46, -34] : local(l, TURN.dolmabahce, [28.996363, 41.037658]);
    let z = 0;
    for (const [w, h] of [[9, 9], [6.6, 7], [5.2, 6], [4.2, 4]]) {
      kit.box(wall, [cx, cy, z], [w, w, h]);
      kit.box("#d9d0bb", [cx, cy, z + h], [w + 0.9, w + 0.9, 0.7]);
      z += h + 0.7;
    }
    kit.dome(LEAD_DARK, [cx, cy, z], 2, 1, 10);
    for (const s of [-1, 1]) kit.rod("#fdfbf2", [cx, cy + s * 2.62, 20.2], [cx, cy + s * 2.75, 20.2], 1.7, 14);
  },

  "tupras-stadyumu": (kit) =>
    stadium(kit, { a: 118, b: 92, h: 34, wall: "#30383d", roof: "#eef1f1", seats: ["#1d2225", "#f4f5f5"] }),
  "rams-park": (kit) =>
    stadium(kit, { a: 118, b: 98, h: 48, wall: "#8d979c", roof: "#dfe4e5", seats: ["#a90432", "#fdb912"] }),
  saracoglu: (kit) => {
    stadium(kit, { a: 112, b: 88, h: 36, wall: "#c9cfd1", roof: "#eef1f1", seats: ["#0a2a66", "#ffe100"] });
    for (const x of [-1, 1]) for (const y of [-1, 1]) kit.box("#e6eaea", [x * 96, y * 78, 0], [9, 9, 50], 0.75);
  },

  "rumeli-hisari"(kit) {
    const tower = (x: number, y: number, r: number, h: number) => {
      kit.tube(STONE, [x, y, 0], r * 1.05, r, h * 0.8, 14);
      kit.tube(STONE_DARK, [x, y, h * 0.8], r * 0.7, r * 0.68, h * 0.2, 14);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        kit.box(STONE, [x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92, h * 0.8], [2, 2, 2.2]);
      }
    };
    const points: [number, number, number, number][] = [
      [62, -6, 11.5, 26], [-52, 96, 13, 33], [-78, -84, 13, 33], [54, 62, 5, 17], [6, 88, 5, 18], [46, -66, 5, 17], [-14, -84, 5, 18], [-84, 8, 5.5, 20],
    ];
    points.forEach((p) => tower(...p));
    const wall = (a: number, b: number) => {
      const [p, q] = [points[a], points[b]];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const length = Math.hypot(dx, dy);
      kit.at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0, (Math.atan2(dy, dx) * 180) / Math.PI, () => {
        kit.box(STONE, [0, 0, 0], [length, 4.4, 12]);
        for (let i = 0; i < length / 5; i++) kit.box(STONE, [-length / 2 + 2 + i * 5, 0, 12], [2.4, 4.4, 1.9]);
      });
    };
    [[0, 3], [3, 4], [4, 1], [1, 7], [7, 2], [2, 6], [6, 5], [5, 0]].forEach(([a, b]) => wall(a, b));
    for (const [x, y] of [[-20, 30], [-34, -20], [10, 20], [-6, -40], [22, -18]]) {
      kit.tube("#7a5a3a", [x, y, 0], 0.9, 0.7, 4, 6);
      kit.ball("#6fa06a", [x, y, 8], [5, 5, 5.6], 1);
    }
  },

  sapphire(kit) {
    kit.box("#dfe7e8", [0, 0, 0], [64, 48, 16]);
    kit.box("#7fb4c8", [0, 0, 16], [30, 26, 172], [0.94, 0.9]);
    for (let z = 28; z < 186; z += 12) kit.box("#dfeef2", [0, 0, z], [30.4, 26.4, 1.4], 1);
    kit.box("#a9d2de", [0, 0, 188], [28, 23, 47], [0.42, 0.7]);
    kit.rod("#dfe7e8", [0, 0, 233], [0, 0, 261], 0.9);
  },

  "camlica-kulesi"(kit) {
    const skin = "#56707f";
    kit.tube("#dfe5e6", [0, 0, 0], 40, 34, 9, 24);
    const profile: [number, number][] = [[0, 17], [40, 12.5], [110, 10], [150, 11.5], [178, 17], [206, 18.5], [232, 15], [250, 9]];
    for (let i = 1; i < profile.length; i++) {
      const [[z0, r0], [z1, r1]] = [profile[i - 1], profile[i]];
      kit.tube(i % 2 ? skin : "#6b8796", [0, 0, z0 + 8], r0, r1, z1 - z0, 18);
    }
    for (const z of [178, 192, 206, 220]) kit.tube("#eaf4f7", [0, 0, z + 8], 18.6, 18.6, 3, 18);
    kit.tube("#dfe5e6", [0, 0, 258], 4.6, 2.6, 60, 10);
    kit.tube("#d8382f", [0, 0, 318], 2.4, 1.4, 30, 8);
    kit.cone("#dfe5e6", [0, 0, 348], 1.3, 21, 8);
  },

  haydarpasa(kit) {
    const wall = "#dcc188";
    const roof = "#5f6f78";
    // U biçimli bina; sırtı denize bakar
    kit.box("#cfc7b4", [0, -26, 0], [104, 14, 1.4]);
    kit.box(wall, [0, -6, 0], [92, 24, 22]);
    for (const s of [-1, 1]) kit.box(wall, [s * 36, 24, 0], [20, 40, 20]);
    kit.box(roof, [0, -6, 22], [94, 26, 12], [0.92, 0.3]);
    for (const s of [-1, 1]) kit.box(roof, [s * 36, 24, 20], [21, 41, 9], [0.3, 0.95]);
    for (let i = 0; i < 11; i++) for (const z of [3, 9.6, 16]) kit.box(GLASS, [-37 + i * 7.4, -18.06, z], [3.4, 0.2, 4.4]);
    kit.box(wall, [0, -17.4, 22], [22, 3, 9], [0.7, 1]);
    kit.rod("#fdfbf2", [0, -19, 27], [0, -18.7, 27], 2.6, 16);
    for (const s of [-1, 1]) {
      kit.tube(wall, [s * 45, -17, 0], 6.4, 6, 29, 14);
      for (const z of [5, 13, 21]) for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        kit.box(GLASS, [s * 45 + Math.cos(a) * 6, -17 + Math.sin(a) * 6, z], [1.4, 1.4, 4]);
      }
      kit.cone(roof, [s * 45, -17, 29], 7.4, 17, 14);
      kit.cone(GOLD, [s * 45, -17, 45.4], 0.5, 3, 5);
    }
  },
};

export function buildLandmark(l: Landmark, solo = false): BufferGeometry {
  const kit = new Kit();
  (BUILDERS[l.id] ?? SIGHT_BUILDERS[l.id])?.(kit, l, solo);
  return kit.done();
}

/**
 * `thick`: uzaktan bakınca halat ve kuleler kaybolmasın diye kalınlık çarpanı.
 * `far`: tabliye çizilmez, haritanın kendi yolu tabliye olur; yalnızca kuleler ve halatlar yükselir.
 */
export function buildSpan(span: Span, thick: number, far: boolean): { solid: BufferGeometry; cables: BufferGeometry } {
  const s = far ? { ...span, deck: 0 } : span;
  const kit = new Kit();
  const steel = far ? "#8ba0ab" : "#dfe6e8";
  const leg = 7 * thick;
  const deckThick = 3.2 * Math.min(3, thick);
  const wide = s.width * 2 * Math.min(1.6, 0.7 + thick * 0.3);
  if (!far) {
    // Tabliye iki uçta rampayla yere iner; araçların yüksekliğiyle aynı eğri.
    const [flat, ramp] = [s.half - 60, s.ramp];
    const height = (x: number) => s.deck * (1 - smoothRamp(flat, flat + ramp, Math.abs(x)));
    const xs = [-flat - ramp, ...Array.from({ length: 9 }, (_, i) => -flat - ramp * (1 - (i + 1) / 10)), -flat, flat, ...Array.from({ length: 9 }, (_, i) => flat + (ramp * (i + 1)) / 10), flat + ramp];
    for (let i = 1; i < xs.length; i++) {
      const [a, b] = [xs[i - 1], xs[i]];
      const slab = (color: string, w: number, top: number, thickness: number, y = 0) =>
        kit.extrude(color, [[a, height(a) + top - thickness], [b, height(b) + top - thickness], [b, height(b) + top], [a, height(a) + top]], w, [0, y, 0]);
      slab("#b9c5c9", wide, 0, deckThick);
      slab("#74838a", wide * 0.92, 0.25, 0.25);
      for (const side of [-1, 1]) slab(steel, 1.2 * thick, 1.1, deckThick * 0.8, side * wide * 0.5);
    }
  }
  const cables = new Kit();
  const r = 0.75 * thick;
  if (s.stayed) {
    for (const x of [-s.main, s.main]) {
      for (const side of [-1, 1]) kit.rod(steel, [x, side * s.width * 1.5, 0], [x, side * s.width * 0.42, s.tower], leg * 0.6, 8);
      if (!far) kit.box(steel, [x, 0, s.deck - deckThick * 2], [leg, wide, deckThick]);
      for (let i = 1; i <= 9; i++) for (const d of [-1, 1]) for (const side of [-1, 1]) {
        const reach = d * Math.sign(-x) > 0 ? 58 * i : 36 * i;
        cables.rod("#ffffff", [x, side * s.width * 0.5, s.tower - 18 - (9 - i) * 9], [x + d * reach, side * s.width, s.deck], r * 0.55, 4);
      }
    }
  } else for (const x of [-s.main, s.main]) pylon(kit, x, s.tower, s.deck, Math.max(s.width, leg * 0.7), leg, steel);

  const top = s.tower - (s.stayed ? 14 : 3);
  const low = s.deck + (s.stayed ? 12 : 8);
  const sag = (x: number) => low + (top - low) * (x / s.main) ** 2;
  const steps = 28;
  for (const side of [-1, 1]) {
    const y = side * (s.stayed ? s.width * 0.5 : s.width + leg * 0.4);
    for (let i = 0; i < steps; i++) {
      const [a, b] = [-s.main + (2 * s.main * i) / steps, -s.main + (2 * s.main * (i + 1)) / steps];
      cables.rod("#ffffff", [a, y, sag(a)], [b, y, sag(b)], r, 5);
      if (!far && (!s.stayed || Math.abs(a) < s.main * 0.45)) cables.rod("#ffffff", [a, y, sag(a)], [a, y, s.deck], r * 0.32, 4);
    }
    for (const e of [-1, 1]) cables.rod("#ffffff", [e * s.main, y, top], [e * (s.half + 60), y, s.deck * 0.75], r, 5);
  }
  return { solid: kit.done(), cables: cables.done() };
}

/** Galata Köprüsü'nün balıkçıları: kova, olta ve misina. */
export function buildFishermen(reach = 205): BufferGeometry {
  const kit = new Kit();
  const coats = ["#c0392b", "#2c6e9b", "#3c6e47", "#d08a2e", "#5d4a7e", "#38464d", "#b0533c"];
  let n = 0;
  for (const side of [-1, 1]) for (let x = -reach; x <= reach; x += 7.3) {
    if (Math.abs(x) < 34 || (n * 7) % 11 < 2) {
      n++;
      continue;
    }
    const px = x + ((n * 37) % 10) * 0.4;
    kit.at(px, side * 19.2, 6.85, side * 90, () => {
      const coat = coats[n % coats.length];
      kit.tube("#2b3438", [0, 0, 0], 0.5, 0.42, 1.1, 6);
      kit.tube(coat, [0, 0, 1.0], 0.62, 0.44, 1.35, 7);
      kit.ball("#e3b48f", [0, 0, 2.75], 0.42, 1);
      if (n % 3) kit.tube(n % 2 ? "#1b2226" : coat, [0, 0, 2.95], 0.46, 0.34, 0.34, 7);
      kit.rod("#6b4a2a", [0.4, 0.2, 1.7], [4.6, 0.3, 5.2], 0.07, 4);
      kit.rod("#e9eef0", [4.6, 0.3, 5.2], [5.6, 0.3, -6.6], 0.025, 3);
      kit.tube(n % 2 ? "#2f7fb5" : "#e0483a", [-1.1, 0.7, 0], 0.32, 0.4, 0.62, 8);
    });
    n++;
  }
  return kit.done();
}

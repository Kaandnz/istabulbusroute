/** Binaya asılı gerçek parçalar: balkonlar, çamaşır, klima, çanak anten ve türüne göre dükkân önleri. Yalnız yakında kurulur. */
import { type BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, type ShaderMaterial } from "three";
import { hash } from "../alive/city/build";
import type { Kit } from "../alive/kit";
import { MATTE, Shell } from "./cars";
import { SHOP, STACK } from "./quarter";
import type { Terrain } from "./terrain";

/** `CAR_FRAGMENT` türleri: 1 binanın boyası, 7 göğü yansıtan cam, 6 gece ışıyan; 9 balkon kapısının camı, 10 yalnız yakında görünen ince demir (`FRONT_VERTEX`). */
const [PAINTED, GLASS, GLOWS, DOOR, FINE] = [1, 7, 6, 9, 10];
const DEEP = 1.15;

/** Döşeme, kapı ve korkuluk. x duvardan dışarı, y cephe boyunca. */
function balcony(cells: 1 | 2, rail: number): BufferGeometry {
  const w = cells === 1 ? 2.8 : 5.6;
  const door = cells === 1 ? 0 : -1.5;
  const shell = new Shell()
    .part(MATTE, (kit) => kit.box("#dcd8cf", [DEEP / 2, 0, -0.14], [DEEP, w, 0.15]).box("#f3f3f1", [0.04, door, 0], [0.07, 2.3, 2.48]))
    .part(DOOR, (kit) => {
      for (const y of [-0.55, 0.55]) kit.box("#ffffff", [0.085, door + y, 0.12], [0.02, 0.96, 2.22]);
    });
  const around = (kind: number, color: string, z: number, high: number, thick: number) =>
    shell.part(kind, (kit) => {
      kit.box(color, [DEEP - thick / 2, 0, z], [thick, w, high]);
      for (const y of [-w / 2 + thick / 2, w / 2 - thick / 2]) kit.box(color, [DEEP / 2, y, z], [DEEP, thick, high]);
    });
  if (rail === 0) {
    for (const z of [0.28, 0.54, 0.8]) around(FINE, "#3b4044", z, 0.028, 0.028);
    around(MATTE, "#2f3438", 1.03, 0.05, 0.05);
    shell.part(FINE, (kit) => {
      for (let i = 0; i <= cells * 2; i++) kit.box("#3b4044", [DEEP - 0.02, -w / 2 + 0.02 + ((w - 0.04) * i) / (cells * 2), 0], [0.04, 0.04, 1.05]);
    });
  } else if (rail === 1) {
    around(GLASS, "#9fb4bd", 0.08, 0.88, 0.02);
    around(MATTE, "#c9ced1", 0.98, 0.05, 0.05);
  } else if (rail === 2) {
    around(PAINTED, "#ffffff", 0, 0.95, 0.12);
    around(MATTE, "#e9e6df", 0.95, 0.06, 0.17);
  }
  return shell.done();
}
/** Eski evin cumbası: duvarın renginde kapalı çıkma, üç yanı pencere, altı eli böğründe. */
function bay(cells: 1 | 2): BufferGeometry {
  const w = cells === 1 ? 2.3 : 4.4;
  const deep = 0.85;
  const shell = new Shell()
    .part(PAINTED, (kit) => kit.box("#ffffff", [deep / 2, 0, -0.1], [deep, w, 0.85]).box("#ffffff", [deep / 2, 0, 2.45], [deep, w, 0.42]).box("#ffffff", [deep / 2 - 0.05, 0, 0.7], [deep - 0.16, w - 0.16, 1.8]))
    .part(MATTE, (kit) => {
      kit.box("#ece6d8", [deep / 2, 0, -0.16], [deep + 0.08, w + 0.08, 0.09]).box("#ece6d8", [deep / 2, 0, 2.84], [deep + 0.14, w + 0.14, 0.09]).box("#ece6d8", [deep / 2, 0, 0.7], [deep + 0.05, w + 0.05, 0.06]);
      for (const y of [-w / 2 + 0.25, w / 2 - 0.25]) kit.faces("#5a4534", [[[0, y - 0.05, -0.85], [deep - 0.1, y - 0.05, -0.16], [0, y - 0.05, -0.16]], [[0, y + 0.05, -0.16], [deep - 0.1, y + 0.05, -0.16], [0, y + 0.05, -0.85]], [[0, y + 0.05, -0.85], [deep - 0.1, y + 0.05, -0.16], [deep - 0.1, y - 0.05, -0.16], [0, y - 0.05, -0.85]]]);
      const n = cells * 2;
      for (let i = 0; i <= n; i++) kit.box("#ece6d8", [deep - 0.03, -w / 2 + 0.05 + ((w - 0.1) * i) / n, 0.7], [0.09, 0.1, 1.78]);
    });
  return shell
    .part(DOOR, (kit) => {
      const n = cells * 2;
      const wide = (w - 0.1) / n;
      for (let i = 0; i < n; i++) kit.box("#ffffff", [deep - 0.06, -w / 2 + 0.05 + wide * (i + 0.5), 0.8], [0.03, wide - 0.14, 1.6]);
      for (const y of [-w / 2 + 0.06, w / 2 - 0.06]) kit.box("#ffffff", [deep / 2, y, 0.8], [deep - 0.3, 0.03, 1.6]);
    })
    .done();
}
/** Boy pencere ve önündeki ince demir korkuluk. */
function french(): BufferGeometry {
  return new Shell()
    .part(MATTE, (kit) => {
      kit.box("#d8d0c0", [0.18, 0, -0.1], [0.36, 1.7, 0.1]).box("#efe9dc", [0.03, 0, 0], [0.06, 1.5, 2.55]);
      kit.box("#23272a", [0.34, 0, 0.92], [0.03, 1.6, 0.04]).box("#23272a", [0.34, 0, 0.08], [0.03, 1.6, 0.03]);
    })
    .part(FINE, (kit) => {
      for (let i = 0; i <= 8; i++) kit.box("#23272a", [0.34, -0.78 + i * 0.195, 0.08], [0.018, 0.018, 0.85]);
      for (const y of [-0.79, 0.79]) kit.box("#23272a", [0.18, y, 0.92], [0.34, 0.025, 0.035]);
    })
    .part(DOOR, (kit) => {
      for (const y of [-0.35, 0.35]) kit.box("#ffffff", [0.07, y, 0.1], [0.02, 0.6, 2.3]);
    })
    .done();
}
/** Camla kapatılmış balkon. */
function glazed(cells: 1 | 2): BufferGeometry {
  const w = cells === 1 ? 2.8 : 5.6;
  return new Shell()
    .part(GLASS, (kit) => {
      kit.box("#9fb4bd", [DEEP - 0.05, 0, 1.0], [0.02, w - 0.08, 1.75]);
      for (const y of [-w / 2 + 0.05, w / 2 - 0.05]) kit.box("#9fb4bd", [DEEP / 2, y, 1.0], [DEEP - 0.08, 0.02, 1.75]);
    })
    .part(MATTE, (kit) => {
      kit.box("#f1f1ef", [DEEP / 2, 0, 2.75], [DEEP + 0.04, w + 0.04, 0.12]);
      const n = cells * 3;
      for (let i = 0; i <= n; i++) kit.box("#f1f1ef", [DEEP - 0.05, -w / 2 + 0.03 + ((w - 0.06) * i) / n, 1.0], [0.05, 0.05, 1.76]);
    })
    .done();
}
const plain = (build: (kit: Kit) => void) => new Shell().part(MATTE, build).done();

const laundry = () =>
  plain((kit) => {
    kit.box("#d9dcde", [DEEP + 0.14, 0, 0.98], [0.012, 2.3, 0.012]).box("#d9dcde", [DEEP + 0.3, 0, 0.98], [0.012, 2.3, 0.012]);
    const cloth: [string, number, number, number, number][] = [["#f4f2ec", -0.85, 0.52, 0.72, 0.14], ["#4b7fb5", -0.3, 0.42, 0.56, 0.14], ["#d9594c", 0.18, 0.4, 0.5, 0.3], ["#f0d27a", 0.62, 0.36, 0.62, 0.14], ["#8fb58a", 1.0, 0.3, 0.44, 0.3]];
    for (const [c, y, wide, high, x] of cloth) kit.box(c, [DEEP + x, y, 0.98 - high], [0.02, wide, high]);
  });
const cooler = () =>
  plain((kit) =>
    kit.box("#eceae4", [0.2, 0, 0], [0.32, 0.82, 0.56]).box("#6d7478", [0.365, -0.12, 0.06], [0.01, 0.44, 0.44]).box("#4b5256", [0.372, -0.12, 0.25], [0.01, 0.44, 0.03]).box("#4b5256", [0.372, -0.12, 0.06], [0.01, 0.03, 0.44]).box("#8d9498", [0.16, 0, -0.06], [0.3, 0.7, 0.05]),
  ); // prettier-ignore
const dish = () =>
  plain((kit) => {
    kit.rod("#9aa1a5", [0, 0, 0], [0.42, 0, 0.18], 0.02);
    kit.faces("#e7e5df", [Array.from({ length: 12 }, (_, i): [number, number, number] => [0.46 + 0.16 * Math.sin((i / 12) * 6.283), 0.4 * Math.cos((i / 12) * 6.283), 0.24 + 0.36 * Math.sin((i / 12) * 6.283)])]);
    kit.rod("#9aa1a5", [0.46, 0, 0.24], [0.84, 0, 0.12], 0.015).box("#4b5256", [0.86, 0, 0.08], [0.09, 0.07, 0.07]);
  });
const pots = () =>
  plain((kit) => {
    for (const [y, c, r] of [[-0.8, "#5f9148", 0.2], [-0.35, "#d94f6c", 0.16], [0.1, "#6d9a4f", 0.22], [0.6, "#e07a3c", 0.15]] as const) kit.box("#a9583a", [DEEP + 0.12, y, 0.72], [0.18, 0.34, 0.17], 1.1).ball(c, [DEEP + 0.12, y, 0.98], [0.15, r, 0.15], 0);
  });

/** Boyalı ve beyaz çizgili, aşağı eğimli tente. */
const awning = () => {
  const shell = new Shell();
  for (let i = 0; i < 9; i++) {
    const [a, b] = [-2.25 + i * 0.5, -1.75 + i * 0.5];
    shell.part(i % 2 ? MATTE : PAINTED, (kit) =>
      kit.faces("#ffffff", [[[0.05, a, 2.66], [1.35, a, 2.2], [1.35, b, 2.2], [0.05, b, 2.66]], [[1.35, a, 2.2], [1.35, a, 1.99], [1.35, b, 1.99], [1.35, b, 2.2]]]),
    );
  }
  return shell.done();
};
const crates = () =>
  plain((kit) => {
    const fruit = ["#d8352a", "#f08a1d", "#8dbb3a", "#f2cf3b", "#7b2d4c", "#5e9a3f"];
    fruit.forEach((c, i) => {
      const y = (seat: number) => -1.5 + seat * 0.6;
      kit.box("#6f5136", [0.55, y(i), 0], [0.5, 0.5, 0.5]).box("#b98a55", [0.55, y(i), 0.5], [0.62, 0.56, 0.16]);
      for (let k = 0; k < 6; k++) kit.ball(c, [0.38 + (k % 2) * 0.32, y(i) - 0.18 + Math.floor(k / 2) * 0.18, 0.69], 0.1, 0);
    });
  });
const tables = () =>
  plain((kit) => {
    for (const y of [-1.2, 1.1]) {
      kit.tube("#3a3f43", [1.25, y, 0], 0.18, 0.05, 0.05, 8).tube("#3a3f43", [1.25, y, 0], 0.03, 0.03, 0.72, 6).tube("#e9e2d3", [1.25, y, 0.72], 0.36, 0.36, 0.035, 12);
      for (const [dx, s] of [[-0.62, -1], [0.62, 1]] as const) {
        kit.box("#a5673a", [1.25 + dx, y, 0.42], [0.4, 0.4, 0.045]).box("#a5673a", [1.25 + dx + s * 0.19, y, 0.46], [0.04, 0.4, 0.42]);
        for (const [a, b] of [[-0.17, -0.17], [0.17, -0.17], [0.17, 0.17], [-0.17, 0.17]]) kit.box("#4b3423", [1.25 + dx + a, y + b, 0], [0.035, 0.035, 0.42]);
      }
      kit.tube("#b5341f", [1.2, y + 0.1, 0.755], 0.03, 0.035, 0.09, 6);
    }
  });
/** Eczanenin duvara dik kırmızı E'si. */
const cross = () =>
  new Shell()
    .part(GLOWS, (kit) => kit.box("#d3151c", [0.62, 0, 3.5], [0.8, 0.14, 0.8]))
    .part(GLOWS, (kit) => {
      for (const s of [-1, 1]) {
        const at = (u: number) => 0.62 + u * s;
        kit.box("#ffffff", [at(-0.17), s * 0.075, 3.62], [0.12, 0.012, 0.56]);
        for (const z of [3.62, 3.84, 4.06]) kit.box("#ffffff", [at(0.04), s * 0.075, z], [0.36, 0.012, 0.12]);
      }
    })
    .part(MATTE, (kit) => kit.box("#7a8286", [0.12, 0, 3.86], [0.24, 0.05, 0.05]))
    .done();
/** Berberin döner direği. */
const pole = () =>
  new Shell()
    .part(GLOWS, (kit) => {
      for (let i = 0; i < 9; i++) kit.tube(["#f4f4f2", "#cf2a2a", "#2b55a5"][i % 3], [0.24, 2.05, 1.5 + i * 0.09], 0.085, 0.085, 0.09, 8);
    })
    .part(MATTE, (kit) => kit.tube("#c4c9cc", [0.24, 2.05, 1.42], 0.1, 0.1, 0.08, 8).tube("#c4c9cc", [0.24, 2.05, 2.31], 0.1, 0.1, 0.08, 8).box("#7a8286", [0.1, 2.05, 1.44], [0.2, 0.05, 0.04]))
    .done();

type Piece = InstancedMesh<BufferGeometry, ShaderMaterial>;
const TENTS = ["#b3261f", "#1d6b47", "#1c4f8a", "#c9781a", "#7a2b3d"].map((c) => new Color(c).convertLinearToSRGB());

export class Fronts {
  readonly group = new Group();
  private rails: Piece[][];
  private closed: Piece[];
  private extra: Record<"laundry" | "cooler" | "dish" | "pots" | "awning" | "crates" | "tables" | "cross" | "pole", Piece>;
  private panes: Piece;
  private pieces: Piece[] = [];
  private m = new Matrix4();
  private tint = new Color();

  constructor(part: ShaderMaterial, shop: ShaderMaterial, phone: boolean) {
    const room = phone ? 260 : 620;
    const crowd = (g: BufferGeometry, most: number, material = part, roots = 3) => {
      g.setAttribute("aRoot", new InstancedBufferAttribute(new Float32Array(most * roots), roots));
      const mesh: Piece = new InstancedMesh(g, material, most);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(most * 3), 3);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      this.pieces.push(mesh);
      return mesh;
    };
    this.rails = [1, 2].map((cells) => [0, 1, 2, 3, 4].map((rail) => crowd(rail === 3 ? bay(cells as 1 | 2) : rail === 4 ? french() : balcony(cells as 1 | 2, rail), rail === 4 && cells === 2 ? 1 : room)));
    this.closed = [1, 2].map((cells) => crowd(glazed(cells as 1 | 2), room >> 1));
    this.extra = {
      laundry: crowd(laundry(), room >> 2), cooler: crowd(cooler(), room >> 1), dish: crowd(dish(), room >> 2), pots: crowd(pots(), room >> 2),
      awning: crowd(awning(), 40), crates: crowd(crates(), 24), tables: crowd(tables(), 24), cross: crowd(cross(), 24), pole: crowd(pole(), 16),
    }; // prettier-ignore
    const pane = new PlaneGeometry(4.6, 3.4).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0.07, 0, 1.7);
    pane.setAttribute("aShop", new InstancedBufferAttribute(new Float32Array(70 * 3), 3));
    this.panes = crowd(pane, 70, shop, 2);
  }

  /** Parçayı duvara asar. `m` dışarı bakan yönü taşır. */
  private hang(mesh: Piece, hx: number, hy: number, seed: number, paint?: Color): number {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return -1;
    mesh.count++;
    mesh.setMatrixAt(i, this.m);
    const root = mesh.geometry.getAttribute("aRoot") as InstancedBufferAttribute;
    if (root.itemSize === 3) root.setXYZ(i, hx, hy, seed);
    else root.setXY(i, hx, hy);
    if (paint) mesh.instanceColor!.setXYZ(i, paint.r, paint.g, paint.b);
    return i;
  }
  private place(x: number, y: number, z: number, angle: number, wide = 1) {
    this.m.makeRotationZ(angle);
    const e = this.m.elements;
    [e[4], e[5]] = [e[4] * wide, e[5] * wide];
    this.m.setPosition(x, y, z);
  }

  gather(terrain: Terrain, x: number, y: number, reach: number) {
    for (const p of this.pieces) p.count = 0;
    const near: [d: number, stack: Float32Array, i: number, cx: number, cy: number][] = [];
    const shops: { d: number; x: number; y: number; angle: number; shop: number; room: number; tone: number; hx: number; hy: number }[] = [];
    for (const { tile } of terrain.tiles.values()) {
      const [cx, cy] = tile.corner;
      if (x < cx - reach || x > cx + tile.size + reach || y > cy + reach || y < cy - tile.size - reach) continue;
      const s = tile.stacks;
      for (let i = 0; i < s.length; i += STACK) {
        const d = Math.hypot(s[i] + cx - x, s[i + 1] + cy - y);
        if (d < reach) near.push([d, s, i, cx, cy]);
      }
      for (const p of tile.signs) {
        const d = Math.hypot(p.x + cx - x, p.y + cy - y);
        if (p.shop >= 0 && d < reach) shops.push({ d, x: p.x + cx, y: p.y + cy, angle: Math.atan2(p.ny, p.nx), shop: p.shop, room: p.room, tone: p.tone, hx: p.home[0] + cx, hy: p.home[1] + cy });
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    shops.sort((a, b) => a.d - b.d);
    for (const [, s, i, cx, cy] of near) {
      const [px, py, z, floors, angle, scale, cells, rail, seed, hx, hy] = s.subarray(i, i + 11);
      this.tint.setRGB(s[i + 11] / 255, s[i + 12] / 255, s[i + 13] / 255);
      for (let k = 0; k < floors; k++) {
        const own = hash(seed * 91 + k * 7.3, seed * 13 + k);
        const [wx, wy, wz] = [px + cx, py + cy, z + k * 3.05];
        this.place(wx, wy, wz, angle, scale);
        if (this.hang(this.rails[cells - 1][rail], hx + cx, hy + cy, own, this.tint) < 0) break;
        // Cumbada ve demir korkulukta ne cam vardır ne çamaşır.
        if (rail > 2) continue;
        if (own < 0.2) this.hang(this.closed[cells - 1], hx + cx, hy + cy, own);
        else if (own < 0.36) this.hang(this.extra.laundry, hx + cx, hy + cy, own);
        else if (own < 0.46) this.hang(this.extra.pots, hx + cx, hy + cy, own);
        // Klima ve çanak balkonun yanındaki duvarda durur.
        const side = (own > 0.5 ? 1 : -1) * (cells * 1.5 * scale - 0.02);
        const [ox, oy] = [-Math.sin(angle) * side, Math.cos(angle) * side];
        if (own > 0.42 && own < 0.72) {
          this.place(wx + ox, wy + oy, wz + 1.9, angle);
          this.hang(this.extra.cooler, hx + cx, hy + cy, own);
        } else if (own > 0.86) {
          this.place(wx + ox, wy + oy, wz + 1.2, angle);
          this.hang(this.extra.dish, hx + cx, hy + cy, own);
        }
      }
    }
    const kinds = this.panes.geometry.getAttribute("aShop") as InstancedBufferAttribute;
    for (const s of shops) {
      this.place(s.x, s.y, 0, s.angle);
      const i = this.hang(this.panes, s.hx, s.hy, 0);
      if (i < 0) break;
      kinds.setXYZ(i, s.shop, s.tone, hash(s.tone * 77, s.tone * 31));
      const { extra } = this;
      if (s.room > 1.7 && ([SHOP.market, SHOP.cafe, SHOP.bakery, SHOP.butcher] as number[]).includes(s.shop)) this.hang(extra.awning, s.hx, s.hy, s.tone, TENTS[Math.floor(s.tone * TENTS.length)]);
      if (s.room > 1.9 && s.shop === SHOP.market) this.hang(extra.crates, s.hx, s.hy, s.tone);
      if (s.room > 2.9 && s.shop === SHOP.cafe) this.hang(extra.tables, s.hx, s.hy, s.tone);
      if (s.shop === SHOP.pharmacy) this.hang(extra.cross, s.hx, s.hy, s.tone);
      if (s.shop === SHOP.hair) this.hang(extra.pole, s.hx, s.hy, s.tone);
    }
    kinds.needsUpdate = true;
    for (const p of this.pieces) {
      p.visible = p.count > 0;
      if (!p.count) continue;
      p.instanceMatrix.needsUpdate = true;
      p.instanceColor!.needsUpdate = true;
      (p.geometry.getAttribute("aRoot") as InstancedBufferAttribute).needsUpdate = true;
    }
  }

  dispose() {
    for (const p of this.pieces) {
      p.geometry.dispose();
      p.dispose();
    }
  }
}

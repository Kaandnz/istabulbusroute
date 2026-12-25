/** Kaldırımdaki eşya: trafik ışığı, levha, duba, çöp kutusu, bank ve sokak kedisi. Çarpınca devrilir, kedi kaçar. */
import { type BufferGeometry, CanvasTexture, CircleGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, LinearMipmapLinearFilter, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from "three";
import { streetCat } from "../alive/cat";
import type { Kit } from "../alive/kit";
import { CHROME, MATTE, Shell } from "./cars";
import { PROP } from "./ground";
import { hilly, onHills } from "./hills";
import * as S from "./shaders";
import { signal } from "./signals";
import type { Terrain } from "./terrain";

type Uniforms = Record<string, { value: unknown }>;
const POLE = "#8d969b";
const pole = (kit: Kit, high: number) => kit.tube(POLE, [0, 0, 0], 0.045, 0.04, high, 7).tube("#6d767b", [0, 0, 0], 0.075, 0.07, 0.12, 7);

/** Levhalar tek dokuda, gözler soldan sağa. */
const CELLS = ["cross", "fifty", "thirty", "seventy", "nopark"] as const;
function atlas(): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [128 * CELLS.length, 128];
  const pen = canvas.getContext("2d")!;
  const disc = (x: number, r: number, color: string) => {
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc(x, 64, r, 0, Math.PI * 2);
    pen.fill();
  };
  CELLS.forEach((what, i) => {
    const x = i * 128 + 64;
    if (what === "cross") {
      pen.fillStyle = "#1459a8";
      pen.beginPath();
      pen.roundRect(x - 60, 4, 120, 120, 10);
      pen.fill();
      pen.fillStyle = "#ffffff";
      pen.beginPath();
      pen.moveTo(x, 18);
      pen.lineTo(x + 50, 108);
      pen.lineTo(x - 50, 108);
      pen.fill();
      // Yürüyen adam ve çizgiler
      pen.fillStyle = "#14191d";
      pen.beginPath();
      pen.arc(x + 2, 47, 6.5, 0, 7);
      pen.fill();
      pen.strokeStyle = "#14191d";
      pen.lineWidth = 7;
      pen.lineCap = "round";
      pen.stroke(new Path2D(`M${x + 1} 58L${x - 2} 76L${x - 13} 95M${x - 2} 76L${x + 11} 95M${x + 1} 60L${x - 12} 72M${x + 1} 60L${x + 13} 71`));
      return;
    }
    disc(x, 61, "#ffffff");
    disc(x, 58, "#c8161d");
    if (what === "nopark") {
      disc(x, 45, "#1459a8");
      pen.strokeStyle = "#c8161d";
      pen.lineWidth = 13;
      pen.stroke(new Path2D(`M${x - 33} 31L${x + 33} 97`));
      return;
    }
    disc(x, 44, "#ffffff");
    pen.fillStyle = "#14191d";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.font = '700 62px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
    pen.fillText({ fifty: "50", thirty: "30", seventy: "70" }[what], x, 68);
  });
  const map = new CanvasTexture(canvas);
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 4;
  return map;
}

/** Kedinin rengi doğrusal gelir, sahnenin gölgelendiricisi sRGB bekler. */
const cat = (coat: Parameters<typeof streetCat>[0]) => new Shell().take(streetCat(coat).scale(0.42, 0.42, 0.42), () => MATTE).done();

const MODELS: Record<number, () => BufferGeometry> = {
  [PROP.light]: () =>
    new Shell()
      .part(MATTE, (kit) => kit.tube("#3a4247", [0, 0, 0], 0.075, 0.06, 3.5, 8).tube("#2c3337", [0, 0, 0], 0.13, 0.12, 0.35, 8).box("#15191c", [0.05, 0, 2.55], [0.2, 0.34, 0.98]))
      .part(MATTE, (kit) => {
        for (const z of [2.72, 3.03, 3.34]) kit.box("#0c0f11", [0.2, 0, z + 0.11], [0.16, 0.26, 0.03]);
        kit.box("#e9eaea", [0.045, 0, 2.5], [0.02, 0.46, 1.08]);
      })
      .done(),
  [PROP.cross]: () => new Shell().part(CHROME, (kit) => pole(kit, 2.9)).done(),
  [PROP.nopark]: () => new Shell().part(CHROME, (kit) => pole(kit, 2.6)).done(),
  [PROP.bollard]: () => new Shell().part(MATTE, (kit) => kit.tube("#2a3034", [0, 0, 0], 0.075, 0.07, 0.86, 8).tube("#e8c22a", [0, 0, 0.62], 0.078, 0.078, 0.12, 8).ball("#2a3034", [0, 0, 0.88], 0.085, 1)).done(),
  [PROP.bin]: () => new Shell().part(MATTE, (kit) => kit.tube("#4d5a60", [0, 0, 0], 0.04, 0.04, 1.02, 6).tube("#2f7d4f", [0.02, 0, 0.42], 0.2, 0.25, 0.58, 10).tube("#1f5636", [0.02, 0, 0.98], 0.27, 0.26, 0.06, 10)).done(),
  [PROP.box]: () => new Shell().part(MATTE, (kit) => kit.box("#7d868b", [0, 0, 0], [0.42, 1.05, 1.25]).box("#969fa4", [0, 0, 1.25], [0.5, 1.13, 0.07]).box("#6a7378", [0.215, 0, 0.12], [0.01, 0.03, 1.05]).box("#e8c22a", [0.215, 0.26, 0.82], [0.012, 0.2, 0.2])).done(),
  [PROP.bench]: () =>
    new Shell()
      .part(MATTE, (kit) => {
        for (const y of [-0.62, 0.62]) kit.box("#2c3337", [0, y, 0], [0.46, 0.06, 0.42]).box("#2c3337", [-0.24, y, 0.4], [0.05, 0.06, 0.46]);
        for (const x of [-0.14, 0.02, 0.18]) kit.box("#96683c", [x, 0, 0.42], [0.13, 1.6, 0.045]);
        for (const z of [0.58, 0.76]) kit.box("#a37443", [-0.25, 0, z], [0.04, 1.6, 0.13]);
      })
      .done(),
  [PROP.planter]: () =>
    new Shell()
      .part(MATTE, (kit) => {
        kit.box("#b9b2a5", [0, 0, 0], [0.62, 1.2, 0.5], 1.08).box("#4a3a2c", [0, 0, 0.5], [0.56, 1.14, 0.02]);
        for (const [y, c, r] of [[-0.36, "#5c8a45", 0.3], [0, "#6d9a4f", 0.36], [0.38, "#557f42", 0.29]] as const) kit.ball(c, [0, y, 0.68], [0.28, r, 0.28], 1);
        for (const [x, y] of [[0.16, -0.3], [-0.12, 0.05], [0.18, 0.2], [0.05, 0.42], [-0.1, -0.45]]) kit.ball("#d8405a", [x, y, 0.92], 0.055, 0);
      })
      .done(),
};
for (const k of [PROP.fifty, PROP.thirty, PROP.seventy]) MODELS[k] = MODELS[PROP.nopark];
/** Levhanın gözü ve ortasının yüksekliği. */
const PLATES: Record<number, [cell: number, z: number]> = { [PROP.cross]: [0, 2.55], [PROP.fifty]: [1, 2.28], [PROP.thirty]: [2, 2.28], [PROP.seventy]: [3, 2.28], [PROP.nopark]: [4, 2.28] };
const COATS = ["sarman", "tekir", "smokin"] as Parameters<typeof streetCat>[0][];
const ROOM = 90;

const LAMPS = { red: ["#ff2a1c", 3.34], amber: ["#ffb01f", 3.03], green: ["#1fe07a", 2.72] } as const;

interface Item {
  key: number;
  x: number;
  y: number;
  /** Bastığı kaldırımın yüksekliği. */
  z: number;
  a: number;
  kind: number;
  mesh: InstancedMesh;
  at: number;
  plate: number;
}
interface Fall {
  t: number;
  dx: number;
  dy: number;
  fast: number;
}

export class Street {
  readonly group = new Group();
  private meshes = new Map<number, InstancedMesh>();
  private cats: InstancedMesh[];
  private plates: InstancedMesh<BufferGeometry, ShaderMaterial>;
  private cells: InstancedBufferAttribute;
  private glow: InstancedMesh<BufferGeometry, MeshBasicMaterial>;
  private items: Item[] = [];
  private lights: Item[] = [];
  private fallen = new Map<number, Fall>();
  private moving = new Set<Item>();
  private shown = "";
  private m = new Matrix4();
  private color = new Color();
  /** Gece yarısından sonra ışıklar sarı yanar. */
  night = false;

  constructor(share: Uniforms, fixture: ShaderMaterial) {
    const crowd = (g: BufferGeometry, material: ShaderMaterial | MeshBasicMaterial, room = ROOM) => {
      const mesh = new InstancedMesh(g, material, room);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    };
    const shared = crowd(MODELS[PROP.nopark](), fixture, ROOM * 2);
    for (const kind of Object.keys(MODELS).map(Number)) this.meshes.set(kind, MODELS[kind] === MODELS[PROP.nopark] ? shared : crowd(MODELS[kind](), fixture, kind === PROP.bollard ? ROOM * 2 : ROOM));
    this.cats = COATS.map((c) => crowd(cat(c), fixture, 24));
    // Levha yüzü +x'e bakar; bakanın sağı +y'dir.
    const face = new PlaneGeometry(0.66, 0.66).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0.06, 0, 0);
    this.cells = new InstancedBufferAttribute(new Float32Array(ROOM * 2), 1);
    face.setAttribute("aCell", this.cells);
    this.plates = crowd(face, new ShaderMaterial({ vertexShader: onHills(S.PLATE_VERTEX, "(modelMatrix * instanceMatrix)[3].xy"), fragmentShader: S.PLATE_FRAGMENT, uniforms: { ...share, uMap: { value: atlas() }, uCells: { value: CELLS.length } } }), ROOM * 2) as InstancedMesh<BufferGeometry, ShaderMaterial>;
    this.glow = crowd(new CircleGeometry(0.1, 14).rotateY(Math.PI / 2).translate(0.165, 0, 0), hilly(new MeshBasicMaterial({ fog: false }), share), ROOM) as InstancedMesh<BufferGeometry, MeshBasicMaterial>;
  }

  /** Yakındaki eşyayı dizer. `covers`: durak kurulan yer boş kalır. */
  gather(terrain: Terrain, x: number, y: number, reach: number, covers: (x: number, y: number) => boolean) {
    const near: [number, number, number, number, number][] = [];
    for (const { tile } of terrain.tiles.values()) {
      const [cx, cy] = tile.corner;
      if (x < cx - reach || x > cx + tile.size + reach || y > cy + reach || y < cy - tile.size - reach) continue;
      for (let i = 0; i < tile.props.length; i += 4) {
        const [px, py] = [tile.props[i] + cx, tile.props[i + 1] + cy];
        const d = Math.hypot(px - x, py - y);
        if (d < reach && !covers(px, py)) near.push([d, px, py, tile.props[i + 2], tile.props[i + 3]]);
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const mesh of [...this.meshes.values(), ...this.cats, this.plates]) mesh.count = 0;
    const before = new Set([...this.moving].map((i) => i.key));
    this.items = [];
    this.lights = [];
    this.moving.clear();
    for (const [, px, py, a, kind] of near) {
      const key = Math.round(px * 4) * 1e6 + Math.round(py * 4);
      const mesh = kind === PROP.cat ? this.cats[Math.abs(key) % this.cats.length] : this.meshes.get(kind);
      if (!mesh || mesh.count >= mesh.instanceMatrix.count) continue;
      const item: Item = { key, x: px, y: py, z: terrain.kerb(px, py), a, kind, mesh, at: mesh.count++, plate: -1 };
      if (PLATES[kind] && this.plates.count < this.cells.count) {
        item.plate = this.plates.count++;
        this.cells.setX(item.plate, PLATES[kind][0]);
      }
      if (kind === PROP.light) this.lights.push(item);
      if (before.has(key)) this.moving.add(item);
      this.items.push(item);
      this.pose(item);
    }
    this.cells.needsUpdate = true;
    this.shown = "";
    this.sent();
  }

  private turn = new Quaternion();
  private lean = new Quaternion();
  private spot = new Vector3();
  private axis = new Vector3();
  private one = new Vector3(1, 1, 1);
  private pose(item: Item) {
    const f = this.fallen.get(item.key);
    let [x, y, z] = [item.x, item.y, item.z + 0.01];
    this.turn.setFromAxisAngle(this.axis.set(0, 0, 1), item.a);
    if (f && item.kind === PROP.cat) {
      // Kaçan kedi zıplaya zıplaya gider, sonra yine oturur.
      const run = Math.min(f.t, 1.7);
      x += f.dx * run * 5.4;
      y += f.dy * run * 5.4;
      z += f.t < 1.7 ? Math.abs(Math.sin(f.t * 11)) * 0.32 : 0;
      this.turn.setFromAxisAngle(this.axis, Math.atan2(f.dy, f.dx));
    } else if (f) {
      const slide = f.fast * 0.16 * (1 - Math.exp(-f.t * 3.4));
      const tip = Math.min(1, f.t * 3.6) ** 1.7 * 1.5 + (f.t > 0.28 ? Math.sin((f.t - 0.28) * 17) * Math.exp(-f.t * 5) * 0.22 : 0);
      x += f.dx * slide;
      y += f.dy * slide;
      this.lean.setFromAxisAngle(this.axis.set(-f.dy, f.dx, 0), tip);
      this.turn.premultiply(this.lean);
      z += 0.06;
    }
    this.m.compose(this.spot.set(x, y, z), this.turn, this.one);
    item.mesh.setMatrixAt(item.at, this.m);
    if (item.plate >= 0) this.plates.setMatrixAt(item.plate, this.m.multiply(new Matrix4().makeTranslation(0, 0, PLATES[item.kind][1])));
  }
  private sent() {
    for (const mesh of [...new Set(this.meshes.values()), ...this.cats, this.plates]) mesh.instanceMatrix.needsUpdate = true;
  }

  /** Arabanın değdiği eşya devrilir, yaklaştığı kedi kaçar. @returns devrilen eşya sayısı */
  knock(car: { x: number; y: number; z: number; heading: number; speed: number; length: number; width: number }): number {
    if (car.speed < 0.6 || car.z > 1) return 0;
    let hit = 0;
    const [c, s] = [Math.cos(car.heading), Math.sin(car.heading)];
    for (const item of this.items) {
      const [dx, dy] = [item.x - car.x, item.y - car.y];
      if (Math.abs(dx) + Math.abs(dy) > 22 || this.fallen.has(item.key)) continue;
      const [u, v] = [dx * c + dy * s, -dx * s + dy * c];
      if (item.kind === PROP.cat) {
        if (Math.hypot(Math.max(0, Math.abs(u) - car.length / 2), Math.max(0, Math.abs(v) - car.width / 2)) > 1.6 + car.speed * 0.16) continue;
        // Kaldırım boyunca, arabanın gelmediği yana
        const along = item.a + Math.PI / 2;
        const way = Math.cos(along) * c + Math.sin(along) * s > 0 ? -1 : 1;
        this.fallen.set(item.key, { t: 0, dx: Math.cos(along) * way, dy: Math.sin(along) * way, fast: 0 });
      } else {
        const wide = item.kind === PROP.bench || item.kind === PROP.box || item.kind === PROP.planter ? 0.45 : 0.1;
        if (Math.abs(u) > car.length / 2 + wide || Math.abs(v) > car.width / 2 + wide) continue;
        const side = v / (car.width / 2 + wide);
        const l = Math.hypot(1, side * 0.6);
        this.fallen.set(item.key, { t: 0, dx: (c - s * side * 0.6) / l, dy: (s + c * side * 0.6) / l, fast: car.speed });
        hit++;
      }
      this.moving.add(item);
    }
    return hit;
  }

  update(dt: number, time: number) {
    for (const item of this.moving) {
      const f = this.fallen.get(item.key);
      if (!f || f.t > 2.4) {
        this.moving.delete(item);
        continue;
      }
      f.t += dt;
      this.pose(item);
      item.mesh.instanceMatrix.needsUpdate = true;
      if (item.plate >= 0) this.plates.instanceMatrix.needsUpdate = true;
    }
    const states = [signal(0, time, this.night), signal(Math.PI / 2, time, this.night)];
    const key = `${states}/${this.lights.length}/${this.lights[0]?.key}/${this.moving.size}`;
    if (key === this.shown) return;
    this.shown = key;
    this.glow.count = 0;
    for (const item of this.lights) {
      const state = states[Math.abs(Math.cos(item.a)) > 0.707 ? 0 : 1];
      if (state === "off" || this.fallen.has(item.key)) continue;
      const [tone, z] = LAMPS[state];
      this.m.makeRotationZ(item.a).setPosition(item.x, item.y, item.z + z);
      this.glow.setMatrixAt(this.glow.count, this.m);
      this.glow.setColorAt(this.glow.count++, this.color.set(tone));
    }
    this.glow.instanceMatrix.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
  }

  dispose() {
    (this.plates.material.uniforms.uMap.value as CanvasTexture).dispose();
    for (const mesh of [...new Set(this.meshes.values()), ...this.cats, this.plates, this.glow]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.plates.material.dispose();
    this.glow.material.dispose();
  }
}

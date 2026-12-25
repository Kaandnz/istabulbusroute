/** Görev ve rota için kurulanlar: yoldaki şerit, durak, istasyon, iskele, tünel, teleferik halatı, köpük izi. */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
} from "three";
import { raw } from "../alive/light";
import { CHROME, GLASS, MATTE, PAINT, Shell, SIGN } from "./cars";
import { hilly, onHills } from "./hills";
import * as S from "./shaders";
import type { Track } from "./track";
import { Herd } from "./traffic";

type Uniforms = Record<string, { value: unknown }>;
const u = <T>(value: T) => ({ value });
const tone = (hex: string) => {
  const { r, g, b } = raw(hex);
  return [r, g, b];
};

/** Yolun üstünde akan rota şeridi. */
export class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private static STEPS = 64;
  private built = -Infinity;
  constructor(share: Uniforms) {
    const n = Ribbon.STEPS + 1;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(n * 6), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aLine", new BufferAttribute(new Float32Array(n * 4), 2).setUsage(DynamicDrawUsage));
    g.setIndex(Array.from({ length: Ribbon.STEPS }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.mesh = new Mesh(g, new ShaderMaterial({ vertexShader: onHills(S.RIBBON_VERTEX), fragmentShader: S.RIBBON_FRAGMENT, uniforms: { ...share, uTone: u(tone("#ffc20e")), uFrom: u(0) }, transparent: true, depthWrite: false, side: DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }
  paint(color: string) {
    this.mesh.material.uniforms.uTone.value = tone(color);
  }
  hide() {
    this.mesh.visible = false;
    this.built = -Infinity;
  }
  /** `place`: şeridin çizgiden sağa payı ve yerin yüksekliği. */
  show(track: Track, s: number, wide: number, reach: number, place: (x: number, y: number, angle: number) => { aside: number; z: number }) {
    this.mesh.material.uniforms.uFrom.value = s;
    this.mesh.visible = true;
    if (Math.abs(s - this.built) < 9) return;
    this.built = s;
    const [position, line] = [this.mesh.geometry.getAttribute("position") as BufferAttribute, this.mesh.geometry.getAttribute("aLine") as BufferAttribute];
    let aside: number | null = null;
    for (let i = 0; i <= Ribbon.STEPS; i++) {
      const at = Math.min(track.length, s - 4 + (i * reach) / Ribbon.STEPS);
      const p = track.spot(at);
      const a = track.heading(at, 3);
      const here = place(p.x, p.y, a);
      // Şeritten şeride sıçramaz, süzülür.
      aside = aside === null ? here.aside : aside + (here.aside - aside) * 0.35;
      const [nx, ny] = [-Math.sin(a), Math.cos(a)];
      const [cx, cy] = [p.x - nx * aside, p.y - ny * aside];
      position.setXYZ(i * 2, cx + nx * wide, cy + ny * wide, here.z + 0.05);
      position.setXYZ(i * 2 + 1, cx - nx * wide, cy - ny * wide, here.z + 0.05);
      line.setXY(i * 2, 1, at);
      line.setXY(i * 2 + 1, -1, at);
    }
    position.needsUpdate = line.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Varış işaretinin göründüğü uzaklık, metre. */
const SEEN = 280;

/** Varılacak yerin işareti: yaklaşınca yerdeki halkanın üstünde belirir. */
export class Pin {
  readonly group = new Group();
  private body: Mesh<BufferGeometry, MeshBasicMaterial>;
  private ring: Mesh<BufferGeometry, ShaderMaterial>;
  private fall = 0;
  private at = { x: 0, y: 0 };
  constructor(share: Uniforms) {
    // Haritadaki işaretin kendisi: hep sürücüye dönük düz damla, beyaz çerçeve ve göz
    const drop = (r: number, tip: number) => {
      const shape = new Shape();
      const a = Math.asin(Math.min(0.99, r / (3.1 - tip)));
      shape.moveTo(0, tip);
      shape.lineTo(Math.cos(a) * r, 3.1 - Math.sin(a) * r);
      shape.absarc(0, 3.1, r, -a, Math.PI + a, false);
      shape.closePath();
      return new ShapeGeometry(shape, 24);
    };
    const parts: [BufferGeometry, string, number][] = [
      [drop(1.2, -0.28), "#ffffff", 0],
      [drop(1.05, 0), "#e0263a", 0.02],
      [new CircleGeometry(0.42, 28).translate(0, 3.1, 0), "#ffffff", 0.04],
    ];
    const [position, color, index]: [number[], number[], number[]] = [[], [], []];
    const c = new Color();
    for (const [g, tint, front] of parts) {
      const base = position.length / 3;
      const p = g.getAttribute("position");
      c.set(tint);
      // Düzlem x-y'de çizildi: y yukarı, yüzü +x'e bakar.
      for (let i = 0; i < p.count; i++) {
        position.push(front, p.getX(i), p.getY(i));
        color.push(c.r, c.g, c.b);
      }
      index.push(...Array.from(g.index!.array, (i) => i + base));
      g.dispose();
    }
    const shape = new BufferGeometry();
    shape.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    shape.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
    shape.setIndex(index);
    this.body = new Mesh(shape, hilly(new MeshBasicMaterial({ vertexColors: true, transparent: true, fog: false, side: DoubleSide }), share));
    this.body.renderOrder = 40;
    this.ring = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: onHills(S.RING_VERTEX), fragmentShader: S.RING_FRAGMENT, uniforms: { ...share, uTone: u(tone("#e0263a")) }, transparent: true, depthWrite: false }));
    this.ring.renderOrder = 6;
    this.group.add(this.body, this.ring);
    this.group.visible = false;
    this.body.frustumCulled = this.ring.frustumCulled = false;
  }
  drop(at: [number, number] | null) {
    this.group.visible = !!at;
    if (!at) return;
    this.fall = 1;
    this.move(...at);
  }
  move(x: number, y: number) {
    this.at = { x, y };
  }
  update(dt: number, time: number, eye: { x: number; y: number }) {
    if (!this.group.visible) return;
    this.fall *= Math.exp(-dt * 3.4);
    const [dx, dy] = [this.at.x - eye.x, this.at.y - eye.y];
    const d = Math.hypot(dx, dy);
    // Uzaktayken yolu yerdeki oklar ve haritacık anlatır; işaret ancak varırken, durduğu yerde belirir.
    const near = Math.min(1, Math.max(0, (SEEN - d) / 60));
    this.body.visible = near > 0;
    this.body.material.opacity = near;
    const size = Math.max(1, d * 0.013);
    this.body.position.set(this.at.x, this.at.y, 0.9 + Math.sin(time * 2.2) * 0.1 + this.fall * 60);
    this.body.scale.setScalar(size);
    this.body.rotation.z = Math.atan2(-dy, -dx);
    // Yakında binanın ardında kalır, uzakta üstünden görünür.
    this.body.material.depthTest = d < 70;
    this.ring.visible = d < SEEN;
    this.ring.position.set(this.at.x, this.at.y, 0.07);
    this.ring.scale.setScalar(5.5);
  }
  dispose() {
    for (const m of [this.body, this.ring]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

/** Yazılı levha dokusu. */
function board(text: string, back: string, ink: string, w = 512, h = 96): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = back;
  pen.fillRect(0, 0, w, h);
  pen.fillStyle = ink;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  let size = Math.round(h * 0.62);
  do pen.font = `600 ${size}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
  while (pen.measureText(text).width > w - 36 && (size -= 3) > 16);
  pen.fillText(text, w / 2, h / 2 + 2);
  const map = new CanvasTexture(canvas);
  map.anisotropy = 4;
  return map;
}

/** Ayakta bekleyen insan: mont kendi renginde. */
function person(): BufferGeometry {
  return new Shell()
    .part(MATTE, (kit) => kit.tube("#2b3036", [0, 0, 0], 0.17, 0.15, 0.82, 6))
    .part(PAINT, (kit) => kit.tube("#ffffff", [0, 0, 0.78], 0.25, 0.19, 0.66, 7).ball("#ffffff", [0, 0, 1.4], [0.21, 0.24, 0.12], 0))
    .part(MATTE, (kit) => kit.ball("#d9a987", [0, 0, 1.62], 0.135, 1).ball("#33261d", [-0.03, 0, 1.68], [0.135, 0.14, 0.11], 1))
    .done();
}
const COATS = ["#a8352c", "#2c5a8c", "#3c6e47", "#c98a2a", "#5d4a7e", "#2f363c", "#8a8f94", "#d8cfbd", "#7a3b52", "#26736d"].map(raw);

export interface Halt {
  name: string;
  /** Aracın yaklaştığı yer ve yön. */
  x: number;
  y: number;
  z: number;
  angle: number;
  /** Kaldırımın çizgiden sağa uzaklığı, metre. */
  aside: number;
  waiting: number;
  kind: "road" | "rail" | "tunnel" | "sea" | "air";
  /** Peronun boyu. */
  long: number;
}

/** Duraklar: korunak, peron ya da iskele; bekleyenler ve uzaktan görünen ışık sütunu. */
export class Halts {
  readonly group = new Group();
  private people: Herd;
  private beam: Mesh<CylinderGeometry, ShaderMaterial>;
  private pad: Mesh<PlaneGeometry, ShaderMaterial>;
  private halts: { info: Halt; node: Group }[] = [];
  private textures: CanvasTexture[] = [];
  private m = new Matrix4();

  constructor(private share: Uniforms, private thing: ShaderMaterial) {
    this.people = new Herd(person(), thing, 150);
    this.beam = new Mesh(
      new CylinderGeometry(1, 1, 1, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new ShaderMaterial({ vertexShader: onHills(S.BEAM_VERTEX), fragmentShader: S.BEAM_FRAGMENT, uniforms: { ...share, uTone: u(tone("#ffc20e")) }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }),
    );
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 12;
    this.pad = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ vertexShader: onHills(S.PAD_VERTEX), fragmentShader: S.PAD_FRAGMENT, uniforms: { ...share, uTone: u(tone("#ffc20e")), uSize: u([16, 3]) }, transparent: true, depthWrite: false, side: DoubleSide }));
    this.pad.renderOrder = 6;
    this.beam.visible = this.pad.visible = false;
    this.group.add(this.people.mesh, this.beam, this.pad);
  }

  build(halts: Halt[], color: string, ink: string) {
    this.clear();
    this.beam.material.uniforms.uTone.value = this.pad.material.uniforms.uTone.value = tone(color);
    for (const info of halts) {
      const node = new Group();
      node.position.set(info.x, info.y, info.z);
      node.rotation.z = info.angle;
      this.halts.push({ info, node });
      this.group.add(node);
      if (info.kind === "tunnel") continue; // istasyonu tünelin kendisi kurar
      node.add(new Mesh(this.shape(info, color), this.thing));
      const map = board(info.name.toLocaleUpperCase("tr"), color, ink);
      this.textures.push(map);
      const sign = new ShaderMaterial({ vertexShader: onHills(S.SIGN_VERTEX), fragmentShader: S.SIGN_FRAGMENT, uniforms: { ...this.share, uMap: u(map) } });
      // İki yüzü de düz okunur.
      const put = (x: number, y: number, z: number, w: number, h: number, turn: number) => {
        for (const back of [0, Math.PI]) {
          const mesh = new Mesh(new PlaneGeometry(w, h).rotateX(Math.PI / 2), sign);
          mesh.position.set(x + Math.sin(turn + back) * 0.03, y - Math.cos(turn + back) * 0.03, z);
          mesh.rotation.z = turn + back;
          node.add(mesh);
        }
      };
      const y = -info.aside;
      if (info.kind === "road") {
        // Levha gelene bakar.
        put(7.4, y - 0.7, 2.9, 2.7, 0.52, -Math.PI / 2);
        put(0, y - 2.06, 2.28, 4.6, 0.46, Math.PI);
      } else if (info.kind === "rail") for (const x of [-info.long * 0.3, info.long * 0.3]) put(x, y - 3.1, 2.9, 5.4, 0.9, Math.PI);
      else if (info.kind === "sea") put(0, y - 5.2, 6.1, 9, 1.5, Math.PI);
      else put(0, -4.45, 3.6, 5.4, 0.9, Math.PI);
    }
  }

  private shape({ kind, aside, long }: Halt, color: string): BufferGeometry {
    const shell = new Shell();
    const y = -aside;
    if (kind === "road") {
      shell.part(MATTE, (kit) => {
        for (const x of [-2.4, 2.4]) kit.box("#3a4247", [x, y - 2.1, 0], [0.09, 0.09, 2.55]);
        kit.box("#4a5358", [0, y - 1.45, 2.55], [5.3, 1.7, 0.1]);
        kit.box("#8a6f50", [0, y - 1.75, 0.45], [3.2, 0.42, 0.07]);
        for (const x of [-1.4, 1.4]) kit.box("#3a4247", [x, y - 1.75, 0], [0.08, 0.36, 0.46]);
        kit.tube("#3a4247", [7.4, y - 0.7, 0], 0.06, 0.05, 3.2, 6);
      });
      shell.part(GLASS, (kit) => kit.box("#ffffff", [0, y - 2.12, 0.25], [4.7, 0.05, 1.95]).box("#ffffff", [-2.44, y - 1.5, 0.25], [0.05, 1.2, 1.95]));
    } else if (kind === "rail") {
      shell.part(MATTE, (kit) => {
        kit.box("#b9b4a8", [0, y - 1.9, 0], [long, 3.8, 0.92]);
        kit.box("#e8c53a", [0, y - 0.22, 0.92], [long, 0.3, 0.02]);
        kit.box("#d9d6cc", [0, y - 3.3, 3.6], [long * 0.72, 3.4, 0.16]);
        for (let x = -long * 0.33; x <= long * 0.34; x += long * 0.165) kit.box("#5b656a", [x, y - 3.3, 0.9], [0.16, 0.16, 2.75]);
      });
    } else if (kind === "sea") {
      shell.part(MATTE, (kit) => {
        kit.box("#a98d66", [0, y - 3, -0.6], [34, 6, 1.7]);
        kit.box("#8f7755", [0, y - 6.4, 0.2], [24, 7, 0.95]);
        kit.box("#ece7db", [0, y - 8.2, 1.1], [18, 5.4, 4.3]);
        kit.box("#c2573a", [0, y - 8.2, 5.4], [19.4, 6.6, 1.5], [0.9, 0.35]);
        for (const x of [-15, -7.5, 0, 7.5, 15]) kit.tube("#2b3034", [x, y - 0.2, -0.6], 0.42, 0.42, 1.8, 8);
        for (const x of [-6, -2, 2, 6]) kit.box("#46555e", [x, y - 5.46, 1.6], [2, 0.08, 2.2]);
      });
    } else {
      shell.part(MATTE, (kit) => {
        kit.box("#c9c4b8", [0, 0, -3.4], [11, 9, 3.4]);
        kit.box("#dedad0", [0, -4.2, 0], [11, 0.5, 4.6]).box("#5b656a", [0, 0, 7.4], [12, 9.4, 0.4]);
        for (const x of [-5, 5]) for (const e of [-4, 4]) kit.box("#5b656a", [x, e, 0], [0.4, 0.4, 7.4]);
      });
    }
    shell.part(SIGN, (kit) => kit.box(color, [kind === "road" ? 0 : 0, y - (kind === "road" ? 0.62 : 0.4), kind === "road" ? 2.56 : 0.94], [kind === "road" ? 5.3 : 0.1, 0.06, kind === "road" ? 0.09 : 0.02]));
    return shell.done();
  }

  /** Durağı yolun gerçek kenarına ya da kıyıya oturtur. */
  settle(i: number, x: number, y: number, z: number, angle: number, aside: number) {
    const { info, node } = this.halts[i];
    // Gövde kurulduğu paya göre çizilmiştir; fark düğümle kaydırılır.
    const shift = aside - info.aside;
    node.position.set(x + Math.sin(angle) * shift, y - Math.cos(angle) * shift, z);
    node.rotation.z = angle;
    Object.assign(info, { x, y, z, angle, aside });
  }

  /** Sıradaki durak parlar; bekleyenler sayısınca insan durur. `boarded`: bu durakta binenler. */
  update(next: number, boarded: number, time: number, near: { x: number; y: number }) {
    this.people.mesh.count = 0;
    this.halts.forEach(({ info, node }, i) => {
      node.visible = Math.hypot(info.x - near.x, info.y - near.y) < 900;
      if (Math.abs(i - next) > 1 || i === this.halts.length - 1) return;
      const n = i < next ? 0 : Math.max(0, info.waiting - (i === next ? boarded : 0));
      const [c, s] = [Math.cos(info.angle), Math.sin(info.angle)];
      for (let k = 0; k < n; k++) {
        const spread = info.kind === "road" ? 6.4 : info.kind === "sea" ? 20 : info.kind === "air" ? 5 : info.long * 0.96;
        const lx = ((((k * 0.618) % 1) + ((i * 0.37) % 1)) % 1) * spread - spread / 2;
        const ly = info.kind === "air" ? -2.6 - (k % 2) * 0.7 : -info.aside - 0.9 - (k % 3) * 0.55;
        const lz = info.kind === "road" ? 0 : info.kind === "sea" ? 1.12 : info.kind === "air" ? 0 : info.kind === "tunnel" ? 1.05 : 0.93;
        const turn = info.angle + Math.PI / 2 + Math.sin(k * 2.1 + time * 0.3) * 0.35;
        const size = 0.94 + ((k * 0.37) % 0.16);
        this.m.makeRotationZ(turn).scale({ x: size, y: size, z: size } as never).setPosition(info.x + c * lx - s * ly, info.y + s * lx + c * ly, info.z + lz + Math.abs(Math.sin(time * 1.4 + k)) * 0.012);
        this.people.put(this.m, COATS[(k * 3 + i) % COATS.length], 0);
      }
    });
    this.people.sent();
    const at = this.halts[next]?.info;
    this.beam.visible = !!at && at.kind !== "tunnel";
    this.pad.visible = !!at && at.kind === "road";
    if (!at) return;
    const sea = at.kind === "sea";
    this.beam.position.set(at.x, at.y, at.z);
    this.beam.scale.set(sea ? 12 : 2.2, sea ? 12 : 2.2, sea ? 90 : 46);
    this.pad.position.set(at.x + Math.sin(at.angle) * (at.aside - 1.7), at.y - Math.cos(at.angle) * (at.aside - 1.7), at.z + 0.04);
    this.pad.rotation.z = at.angle;
    this.pad.scale.set(at.long, 3, 1);
    this.pad.material.uniforms.uSize.value = [at.long, 3];
  }

  /** Durağın önü ve peron boş kalsın: buradaki ağaç ve park etmiş araba çizilmez. */
  covers(x: number, y: number): boolean {
    return this.halts.some(({ info }) => {
      if (info.kind !== "rail") return false;
      const [dx, dy, c, s] = [x - info.x, y - info.y, Math.cos(info.angle), Math.sin(info.angle)];
      const side = dx * s - dy * c;
      return Math.abs(dx * c + dy * s) < info.long / 2 + 3 && side > -4 && side < 8;
    }) || this.halts.some(({ info }) => info.kind === "road" && Math.hypot(info.x + Math.sin(info.angle) * info.aside - x, info.y - Math.cos(info.angle) * info.aside - y) < 10);
  }

  clear() {
    for (const { node } of this.halts) {
      node.traverse((o) => {
        (o as Mesh).geometry?.dispose();
        const m = (o as Mesh).material as ShaderMaterial | undefined;
        if (m && m !== this.thing) m.dispose();
      });
      node.removeFromParent();
    }
    for (const t of this.textures) t.dispose();
    this.halts = [];
    this.textures = [];
    this.beam.visible = this.pad.visible = false;
    this.people.mesh.count = 0;
    this.people.sent();
  }
  dispose() {
    this.clear();
    for (const m of [this.beam, this.pad]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.people.mesh.geometry.dispose();
    this.people.mesh.dispose();
  }
}

/** Yüzeyler: 0 duvar, 1 zemin, 2 ray, 3 peron, 4 sarı çizgi, 5 istasyon duvarı, 6 lamba, 7 tavan. */
const CHUNK = 48;
/**
 * Metro tüneli: raya uyan at nalı kesit, istasyonlarda iki peronlu salon. Trenle birlikte parça parça kurulur,
 * arkada kalan atılır.
 */
export class Tunnel {
  readonly group = new Group();
  private chunks = new Map<number, Mesh>();
  private signs: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; map: CanvasTexture }[] = [];
  private material: ShaderMaterial;

  constructor(
    share: Uniforms,
    private track: Track,
    private level: (s: number) => number,
    private stations: { at: number; name: string }[],
    private long: number,
    color: string,
    ink: string,
    private end: number,
  ) {
    this.material = new ShaderMaterial({ vertexShader: onHills(S.TUNNEL_VERTEX), fragmentShader: S.TUNNEL_FRAGMENT, uniforms: { ...share, uTone: u(tone(color)) }, side: DoubleSide });
    for (const st of stations) {
      if (level(st.at) > -6) continue;
      const map = board(st.name.toLocaleUpperCase("tr"), color, ink, 640, 96);
      const p = track.spot(st.at);
      const a = track.heading(st.at);
      for (const k of [-0.46, -0.16, 0.16, 0.46])
        for (const e of [1, -1]) {
          const mesh = new Mesh(new PlaneGeometry(7, 1.05).rotateX(Math.PI / 2), new ShaderMaterial({ vertexShader: onHills(S.SIGN_VERTEX), fragmentShader: S.TUNNEL_SIGN_FRAGMENT, uniforms: { ...share, uMap: u(map) }, side: DoubleSide }));
          const [lx, ly] = [long * k, e * 5.93];
          mesh.position.set(p.x + Math.cos(a) * lx - Math.sin(a) * ly, p.y + Math.sin(a) * lx + Math.cos(a) * ly, level(st.at) + 3.15);
          mesh.rotation.z = a + (e > 0 ? 0 : Math.PI);
          this.group.add(mesh);
          this.signs.push({ mesh, map });
        }
    }
  }

  private hall(s: number): boolean {
    return this.stations.some((st) => Math.abs(s - st.at) < this.long / 2 + 4);
  }

  update(s: number) {
    const [from, to] = [Math.floor((s - 130) / CHUNK), Math.floor((s + 430) / CHUNK)];
    for (const [k, mesh] of this.chunks)
      if (k < from || k > to) {
        mesh.geometry.dispose();
        mesh.removeFromParent();
        this.chunks.delete(k);
      }
    // Karede bir parça: takılma olmaz.
    for (let k = from; k <= to; k++) {
      if (this.chunks.has(k)) continue;
      const mesh = this.make(k);
      this.chunks.set(k, mesh);
      this.group.add(mesh);
      if (this.chunks.size > 4) break;
    }
  }

  private make(k: number): Mesh {
    const [position, info, index] = [[], [], []] as number[][];
    const quad = (points: number[][], kind: number, around: number[][], along: number[]) => {
      const n = position.length / 3;
      points.forEach((p, i) => {
        position.push(...p);
        info.push(around[i][0], along[i], kind, around[i][1]);
      });
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const STEP = 6;
    for (let i = 0; i < CHUNK / STEP; i++) {
      const [s0, s1] = [k * CHUNK + i * STEP, k * CHUNK + (i + 1) * STEP];
      if (s1 < -140 || s0 > this.end + 160 || Math.max(this.level(s0), this.level(s1)) > -1.6) continue;
      const [a, b] = [s0, s1].map((s) => ({ ...this.track.spot(s), angle: this.track.heading(s), z: this.level(s) }));
      const at = (f: typeof a, y: number, z: number) => [f.x - Math.sin(f.angle) * y, f.y + Math.cos(f.angle) * y, f.z + z];
      const mid = (s0 + s1) / 2;
      const hall = this.hall(mid);
      const strip = (y0: number, z0: number, y1: number, z1: number, kind: number, u0: number, u1: number, lit = 0) =>
        quad([at(a, y0, z0), at(b, y0, z0), at(b, y1, z1), at(a, y1, z1)], kind, [[u0, lit], [u0, lit], [u1, lit], [u1, lit]], [s0, s1, s1, s0]);
      const flag = hall ? 1 : 0;
      strip(-1.85, 0, 1.85, 0, 1, -1.85, 1.85, flag);
      for (const e of [-0.75, 0.75]) strip(e - 0.05, 0.16, e + 0.05, 0.16, 2, 0, 1, flag);
      if (hall) {
        for (const e of [1, -1]) {
          strip(e * 1.85, 0, e * 1.75, 1.05, 0, 0, 1, 1);
          strip(e * 1.75, 1.05, e * 2.1, 1.05, 4, 0, 1, 1);
          strip(e * 2.1, 1.05, e * 6, 1.05, 3, 2.1, 6, 1);
          strip(e * 6, 1.05, e * 6, 5.4, 5, 1.05, 5.4, 1);
          strip(e * 6, 5.4, 0, 6.1, 7, 6, 0, 1);
          strip(e * 3.3, 5.68, e * 3.8, 5.62, 6, 0, 1, 1);
        }
        for (const side of [this.hall(mid - STEP) ? 0 : -1, this.hall(mid + STEP) ? 0 : 1]) {
          if (!side) continue;
          // Salonun ucundaki duvar, tünel ağzı açık
          const f = side < 0 ? a : b;
          // Kemerin çevresi: at nalı ile dikdörtgen arasındaki dolgu
          const bow: [number, number][] = Array.from({ length: 13 }, (_, n) => {
            const t = (n / 12) * Math.PI;
            return [Math.cos(t) * 2.95, n === 0 || n === 12 ? 0 : 1.95 + Math.sin(t) * 3.1];
          });
          const rim = bow.map(([y, z]): [number, number] => {
            const k = Math.max(Math.abs(y) / 2.95, z / 5.06) * 0.82;
            return [y / k, z / k];
          });
          for (let n = 1; n < bow.length; n++) quad([at(f, ...bow[n - 1]), at(f, ...bow[n]), at(f, ...rim[n]), at(f, ...rim[n - 1])], 5, [[1, 1], [1, 1], [1.2, 1], [1.2, 1]], [s0, s0, s0, s0]);
          for (const e of [1, -1]) quad([at(f, e * 2.95, 0), at(f, e * 6, 0), at(f, e * 6, 6.1), at(f, e * 2.95, 6.1)], 5, [[1, 1], [2, 1], [4, 1], [4, 1]], [s0, s0, s0, s0]);
          quad([at(f, -2.95, 4.9), at(f, 2.95, 4.9), at(f, 2.95, 6.2), at(f, -2.95, 6.2)], 5, [[4.4, 1], [4.4, 1], [5.4, 1], [5.4, 1]], [s0, s0, s0, s0]);
        }
      } else {
        const arch: [number, number][] = Array.from({ length: 13 }, (_, n) => {
          const t = (n / 12) * Math.PI;
          return [Math.cos(t) * 2.95, n === 0 || n === 12 ? 0 : 1.95 + Math.sin(t) * 3.1];
        });
        for (let n = 1; n < arch.length; n++) strip(arch[n - 1][0], arch[n - 1][1], arch[n][0], arch[n][1], 0, n - 1, n);
        strip(1.85, 0, 2.95, 0, 1, 1.85, 2.95);
        strip(-2.95, 0, -1.85, 0, 1, -2.95, -1.85);
        if (i % 4 === 1) for (const e of [1, -1]) strip(e * 2.55, 3.3, e * 2.42, 3.62, 6, 0, 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("aInfo", new BufferAttribute(new Float32Array(info), 4));
    g.setIndex(index);
    if (position.length) g.computeBoundingSphere();
    const mesh = new Mesh(g, this.material);
    mesh.visible = position.length > 0;
    return mesh;
  }

  dispose() {
    for (const mesh of this.chunks.values()) mesh.geometry.dispose();
    for (const { mesh, map } of this.signs) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      map.dispose();
    }
    this.material.dispose();
    this.group.removeFromParent();
  }
}

/** Teleferik: iki istasyon arasında gerilen halat ve direkler. */
export function cableway(track: Track, level: (s: number) => number, from: number, to: number): BufferGeometry {
  const shell = new Shell();
  const at = (s: number, up: number, side = 0): [number, number, number] => {
    const p = track.spot(s);
    return [p.x - Math.sin(p.angle) * side, p.y + Math.cos(p.angle) * side, level(s) + up];
  };
  shell.part(CHROME, (kit) => {
    const n = 24;
    for (const side of [0, 7]) for (let i = 0; i < n; i++) kit.rod("#9aa3a8", at(from + ((to - from) * i) / n, 6.6, side), at(from + ((to - from) * (i + 1)) / n, 6.6, side), 0.05, 4);
  });
  shell.part(MATTE, (kit) => {
    const n = Math.max(1, Math.round((to - from) / 130));
    for (let i = 1; i < n; i++) {
      const s = from + ((to - from) * i) / n;
      const [x, y, z] = at(s, 7.2, 3.5);
      kit.tube("#7f8a8f", [x, y, 0], 0.55, 0.36, z, 8);
      kit.rod("#7f8a8f", at(s, 7.1, -1.2), at(s, 7.1, 8.2), 0.2, 6);
    }
  });
  return shell.done();
}

/** Metrobüs yolu haritada eksikse: güzergâhın altına serilen dar yol. `skip`: köprüde tabliye zaten vardır. */
export function laneOf(track: Track, from: number, to: number, half: number, face: number, skip: (x: number, y: number) => boolean): BufferGeometry {
  const [position, road, room, index] = [[], [], [], []] as number[][];
  const STEP = 5;
  let last = false;
  for (let s = from; s <= to; s += STEP) {
    const p = track.spot(s);
    const a = track.heading(s, 6);
    const open = !skip(p.x, p.y);
    for (const e of [1, -1]) {
      position.push(p.x - Math.sin(a) * half * e, p.y + Math.cos(a) * half * e, 0);
      road.push(half * e, s, half, face);
      room.push(1000, 1000);
    }
    const n = position.length / 3;
    if (open && last) index.push(n - 4, n - 3, n - 2, n - 3, n - 1, n - 2);
    last = open;
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("aRoad", new BufferAttribute(new Float32Array(road), 4));
  g.setAttribute("aRoom", new BufferAttribute(new Float32Array(room), 2));
  g.setIndex(index);
  return g;
}

/** Vapurun ardında açılan köpük. */
export class Wake {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private static ROOM = 90;
  private trail: { x: number; y: number; a: number; age: number; wide: number }[] = [];
  constructor(share: Uniforms) {
    const n = Wake.ROOM;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(n * 6), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aFoam", new BufferAttribute(new Float32Array(n * 6), 3).setUsage(DynamicDrawUsage));
    g.setIndex(Array.from({ length: n - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.mesh = new Mesh(g, new ShaderMaterial({ vertexShader: onHills(S.WAKE_VERTEX), fragmentShader: S.WAKE_FRAGMENT, uniforms: { ...share }, transparent: true, depthWrite: false, side: DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  update(dt: number, x: number, y: number, heading: number, speed: number, width: number) {
    for (const p of this.trail) {
      p.age += dt;
      p.wide += dt * 0.55;
    }
    const last = this.trail[0];
    if (!last || Math.hypot(last.x - x, last.y - y) > 2.6) {
      this.trail.unshift({ x, y, a: heading, age: 0, wide: width * 0.34 });
      if (this.trail.length > Wake.ROOM) this.trail.pop();
    }
    const [position, foam] = [this.mesh.geometry.getAttribute("position") as BufferAttribute, this.mesh.geometry.getAttribute("aFoam") as BufferAttribute];
    this.trail.forEach((p, i) => {
      const [nx, ny] = [-Math.sin(p.a) * p.wide, Math.cos(p.a) * p.wide];
      position.setXYZ(i * 2, p.x + nx, p.y + ny, 0.05);
      position.setXYZ(i * 2 + 1, p.x - nx, p.y - ny, 0.05);
      const ink = Math.max(0, 1 - p.age / 22) * Math.min(1, speed / 3) * Math.min(1, (i + 0.4) / 3);
      foam.setXYZ(i * 2, 1, i * 2.6, ink);
      foam.setXYZ(i * 2 + 1, -1, i * 2.6, ink);
    });
    this.mesh.geometry.setDrawRange(0, Math.max(0, this.trail.length - 1) * 6);
    position.needsUpdate = foam.needsUpdate = true;
  }
  clear() {
    this.trail = [];
    this.mesh.geometry.setDrawRange(0, 0);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

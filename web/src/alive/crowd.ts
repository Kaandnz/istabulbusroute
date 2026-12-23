/** Seçili hattın duraklarında bekleyenler: sayıları hattın o saatteki doluluğundan gelir. */
import { Color, DoubleSide, Group, InstancedMesh, Matrix4, MeshLambertMaterial } from "three";
import { Kit } from "./kit";
import { deckHeight, type Frame, smooth, toWorld, withSnow } from "./space";

const MOST = 7;
const COATS = ["#d64541", "#2c7fb8", "#f2b134", "#3f8f5b", "#7a5aa6", "#e8ecee", "#34495e", "#e27d60"];

export interface WaitingStop {
  lon: number;
  lat: number;
  /** Yolun yönü, radyan; durak yolun sağında durur. */
  angle: number;
  /** Hattın neresinde, 0..1. */
  frac: number;
}

export class Crowd {
  readonly group = new Group();
  private bodies: InstancedMesh;
  private heads: InstancedMesh;
  private shelters: InstancedMesh;
  private stops: (WaitingStop & { x: number; y: number })[] = [];
  private m = new Matrix4();

  constructor(private limit = 160) {
    const paint = withSnow(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    const body = new Kit().tube("#ffffff", [0, 0, 0.7], 0.3, 0.2, 0.75, 8).done();
    const head = new Kit()
      .tube("#2b3438", [0, 0, 0], 0.2, 0.24, 0.72, 8)
      .ball("#e3b48f", [0, 0, 1.66], 0.22, 1)
      .ball("#3b2a1e", [-0.05, 0, 1.75], [0.21, 0.23, 0.17], 1)
      .done();
    const shelter = new Kit()
      .box("#e9eef0", [0, 0, 2.5], [5.4, 1.9, 0.14])
      .box("#8fb7c6", [0, -0.85, 0.3], [5.0, 0.06, 2.0])
      .box("#c98a4b", [0, -0.45, 0.45], [3.4, 0.5, 0.1])
      .box("#d3202e", [2.72, 0, 1.5], [0.12, 1.5, 0.9]);
    for (const x of [-2.5, 2.5]) for (const y of [-0.85, 0.85]) shelter.box("#7d8b91", [x, y, 0], [0.12, 0.12, 2.5]);
    this.bodies = new InstancedMesh(body, paint, limit * MOST);
    this.heads = new InstancedMesh(head, paint, limit * MOST);
    this.shelters = new InstancedMesh(shelter.done(), paint, limit);
    const color = new Color();
    for (let i = 0; i < limit * MOST; i++) this.bodies.setColorAt(i, color.set(COATS[(i * 5 + (i >> 3)) % COATS.length]));
    for (const mesh of [this.bodies, this.heads, this.shelters]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
    }
    this.group.visible = false;
  }

  setStops(stops: WaitingStop[]) {
    this.stops = stops.slice(0, this.limit).map((s) => {
      const [x, y] = toWorld(s.lon, s.lat);
      return { ...s, x, y };
    });
  }

  /** `busy`: hattın o saatteki doluluğu, 0-100. */
  /** Araçtayken yolun neresinde olduğu: o durağa kadar bekleyenler binmiştir. */
  passed = -1;

  update(f: Frame, busy: number, shelters: boolean): number {
    const grow = smooth(14.7, 15.3, f.zoom);
    this.group.visible = grow > 0 && this.stops.length > 0;
    if (!this.group.visible) return 0;
    // Araçlar da uzakta büyük çizildiği için insanlar onlarla orantılı kalır.
    const s = Math.max(1, 11 * f.mpp ** 0.9) * grow * 0.55 + grow * 0.45;
    const range = f.mpp * 2400;
    let n = 0;
    let k = 0;
    this.stops.forEach((stop, i) => {
      if (Math.hypot(stop.x - f.center[0], stop.y - f.center[1]) > range) return;
      const [c, sn] = [Math.cos(stop.angle), Math.sin(stop.angle)];
      const z = deckHeight(stop.x, stop.y);
      const place = (along: number, side: number, up: number, turn: number, to: InstancedMesh, index: number) => {
        this.m.makeRotationZ(stop.angle + turn).scale({ x: s, y: s, z: s } as never);
        this.m.setPosition(stop.x + (c * along + sn * side) * s, stop.y + (sn * along - c * side) * s, z + up * s);
        to.setMatrixAt(index, this.m);
      };
      if (shelters) place(0, 5.6, 0, 0, this.shelters, k++);
      // Araç gelince sırayla kapıya yürürler.
      const boarding = this.passed < 0 ? 0 : Math.min(1, Math.max(0, (this.passed - stop.frac + 0.0012) / 0.0028));
      const people = Math.round(1 + (busy / 100) * (MOST - 1) * (0.6 + ((i * 7) % 5) * 0.12));
      for (let p = 0; p < Math.min(MOST, people); p++) {
        const seed = i * 13 + p * 7;
        const bounce = f.motion ? Math.max(0, Math.sin(f.time * (2 + (seed % 5) * 0.4) + seed)) ** 6 * 0.16 : 0;
        const along = -2.6 + p * 0.95 + ((seed * 3) % 5) * 0.12;
        const side = 3.9 + ((seed * 11) % 7) * 0.16;
        const turn = Math.PI / 2 + Math.sin(f.motion ? f.time * 0.3 + seed : seed) * 0.6;
        const go = Math.min(1, Math.max(0, boarding * 1.8 - p * 0.13));
        if (go >= 1) continue;
        const [a, b] = [along + (1.2 - along) * go, side + (1.2 - side) * go];
        place(a, b, bounce, turn, this.bodies, n);
        place(a, b, bounce, turn, this.heads, n++);
      }
    });
    this.bodies.count = this.heads.count = n;
    this.shelters.count = k;
    for (const mesh of [this.bodies, this.heads, this.shelters]) mesh.instanceMatrix.needsUpdate = true;
    return f.motion && n ? 30 : 0;
  }
}

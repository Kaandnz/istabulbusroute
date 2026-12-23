/** İstanbul kedisi: maskot (parça parça canlanan) ve haritaya saklanan sokak kedileri (tek parça). */
import { type BufferGeometry, DoubleSide, Group, Mesh, MeshLambertMaterial } from "three";
import { Kit, type Paint } from "./kit";
import type { StreetCat } from "./places";

type Coat = StreetCat["coat"];
interface Fur {
  /** Sırt ve yanlar. */
  coat: Paint;
  /** Karın, göğüs, patiler. */
  soft: string;
  eyes: [string, string];
}

/** Yere göre değişen ama her seferinde aynı leke deseni. */
const patch = (x: number, y: number, z: number) =>
  Math.sin(x * 5.1 + 1.3) + Math.sin(y * 6.3 + x * 2.1) + Math.sin(z * 5.7 - x * 3.2 + 0.6);
const stripes = (base: string, dark: string): Paint => (x, y, z) => (Math.sin(x * 19 + Math.abs(y) * 5 + z * 3) > 0.35 ? dark : base);

const FURS: Record<Coat, Fur> = {
  sarman: { coat: stripes("#f0983a", "#d9761d"), soft: "#fff3e0", eyes: ["#4fa35a", "#4fa35a"] },
  tekir: { coat: stripes("#9a9184", "#5b544b"), soft: "#ece6da", eyes: ["#7fae3f", "#7fae3f"] },
  siyah: { coat: "#2d3036", soft: "#3a3d45", eyes: ["#e8c13a", "#e8c13a"] },
  // Van kedisi gibi: bir gözü mavi, bir gözü kehribar
  beyaz: { coat: "#f8f6f1", soft: "#ffffff", eyes: ["#3f9bd8", "#e2a32e"] },
  smokin: { coat: "#2f3238", soft: "#fbfaf6", eyes: ["#62a94f", "#62a94f"] },
  alaca: { coat: (x, y, z) => (patch(x, y, z) > 0.7 ? "#e58a33" : patch(x, y, z) < -0.5 ? "#33353b" : "#faf6ee"), soft: "#ffffff", eyes: ["#d7a72f", "#d7a72f"] },
};

/** Baş; burnu +x yönüne bakar, merkezi boynun ucunda. */
function head(kit: Kit, fur: Fur, eyes: "open" | "shut") {
  kit.ball(fur.coat, [0, 0, 0], [0.33, 0.36, 0.31], 2);
  kit.ball(fur.soft, [0.24, 0, -0.1], [0.13, 0.17, 0.11], 1);
  kit.ball("#e8808a", [0.375, 0, -0.045], [0.032, 0.045, 0.028], 0);
  for (const s of [-1, 1]) {
    kit.at(-0.02, s * 0.2, 0.2, 0, () => {
      kit.faces(typeof fur.coat === "string" ? fur.coat : fur.coat(0.3, s * 0.2, 0.3), [
        [[0.1, -0.12, 0], [0.1, 0.12, 0], [0, s * 0.045, 0.27]],
        [[0.1, 0.12, 0], [-0.09, 0.12, 0], [0, s * 0.045, 0.27]],
        [[-0.09, 0.12, 0], [-0.09, -0.12, 0], [0, s * 0.045, 0.27]],
        [[-0.09, -0.12, 0], [0.1, -0.12, 0], [0, s * 0.045, 0.27]],
      ]);
      kit.faces("#f1a7ab", [[[0.108, -0.07, 0.03], [0.108, 0.07, 0.03], [0.035, s * 0.035, 0.19]]]);
    });
    if (eyes === "open") {
      kit.ball(fur.eyes[s < 0 ? 0 : 1], [0.262, s * 0.145, 0.055], [0.05, 0.066, 0.078], 1);
      kit.ball("#101418", [0.303, s * 0.15, 0.055], [0.018, 0.026, 0.058], 1);
      kit.ball("#ffffff", [0.318, s * 0.135, 0.085], 0.014, 0);
    } else {
      kit.rod("#20262a", [0.312, s * 0.09, 0.05], [0.292, s * 0.15, 0.022], 0.013, 4);
      kit.rod("#20262a", [0.292, s * 0.15, 0.022], [0.262, s * 0.21, 0.05], 0.013, 4);
    }
    for (const z of [-0.02, 0.03]) kit.rod("#ffffff", [0.32, s * 0.09, -0.08], [0.3, s * 0.42, -0.1 + z * 2.4], 0.006, 3);
  }
}

const tailPiece = (kit: Kit, fur: Fur, last: boolean) => {
  kit.rod(last ? fur.soft : fur.coat, [0, 0, 0], [-0.17, 0, 0], last ? 0.052 : 0.062, 7);
  kit.ball(last ? fur.soft : fur.coat, [-0.17, 0, 0], last ? 0.052 : 0.062, 1);
};

/** Oturan kedinin gövdesi; başı ve kuyruğu ayrı. */
function sitting(kit: Kit, fur: Fur) {
  kit.ball(fur.coat, [-0.14, 0, 0.29], [0.33, 0.33, 0.29], 2);
  kit.ball(fur.coat, [0.03, 0, 0.55], [0.23, 0.25, 0.37], 2);
  kit.ball(fur.soft, [0.14, 0, 0.55], [0.145, 0.17, 0.27], 1);
  for (const s of [-1, 1]) {
    kit.ball(fur.coat, [-0.06, s * 0.25, 0.19], [0.24, 0.12, 0.19], 1);
    kit.ball(fur.soft, [0.17, s * 0.27, 0.05], [0.11, 0.075, 0.055], 1);
    kit.tube(fur.coat, [0.19, s * 0.11, 0.05], 0.072, 0.082, 0.44, 8);
    kit.ball(fur.soft, [0.225, s * 0.11, 0.055], [0.105, 0.08, 0.06], 1);
  }
}

const SIT_HEAD = [0.13, 0, 1.0] as const;

/** Haritadaki sokak kedisi: oturur, kuyruğu yana kıvrık. */
export function streetCat(coat: Coat): BufferGeometry {
  const fur = FURS[coat];
  const kit = new Kit();
  sitting(kit, fur);
  kit.at(...SIT_HEAD, 0, () => head(kit, fur, "open"));
  let [x, y, turn] = [-0.4, 0, -25];
  for (let i = 0; i < 5; i++) {
    kit.at(x, y, 0.07, turn, () => tailPiece(kit, fur, i === 4));
    const a = ((turn + 180) * Math.PI) / 180;
    x += Math.cos(a) * 0.17;
    y += Math.sin(a) * 0.17;
    turn += 34;
  }
  return kit.done();
}

export type Mood = "sit" | "walk" | "sleep";
export interface Wear {
  hat: boolean;
  umbrella: boolean;
  scarf: boolean;
}

/** Saat çubuğunun üstünde yaşayan maskot. */
export class Cat {
  readonly root = new Group();
  private poses: Record<Mood, Group>;
  private heads: { open: Mesh; shut: Mesh; holder: Group; pose: Mood }[] = [];
  private tails: Partial<Record<Mood, Group[]>> = {};
  private legs: Group[] = [];
  private torso = new Group();
  private hats: Mesh[] = [];
  private scarves: Mesh[] = [];
  private umbrella: Mesh;
  private material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  private look = { yaw: 0, tilt: 0 };
  private hop = 0;
  private pet = 0;

  constructor(coat: Coat) {
    const fur = FURS[coat];
    const mesh = (build: (kit: Kit) => void) => {
      const kit = new Kit();
      build(kit);
      return new Mesh(kit.done(), this.material);
    };
    const withHead = (pose: Mood, parent: Group, x: number, y: number, z: number) => {
      const holder = new Group();
      holder.position.set(x, y, z);
      const open = mesh((k) => head(k, fur, "open"));
      const shut = mesh((k) => head(k, fur, "shut"));
      const hat = mesh((k) => {
        k.tube("#ffffff", [-0.03, 0, 0.21], 0.25, 0.25, 0.09, 14);
        k.at(-0.03, 0, 0.29, 0, () => {
          k.cone("#d3202e", [0, 0, 0], 0.225, 0.3, 14);
          k.rod("#d3202e", [0, 0, 0.24], [-0.17, 0.05, 0.27], 0.055, 7);
          k.ball("#ffffff", [-0.21, 0.06, 0.25], 0.075, 1);
        });
      });
      const scarf = mesh((k) => {
        k.ring("#2f7fb5", [-0.03, 0, -0.27], 0.17, 0.062, 14);
        k.box("#2f7fb5", [0.15, 0.09, -0.56], [0.05, 0.1, 0.3]);
        k.box("#ffffff", [0.152, 0.09, -0.5], [0.052, 0.102, 0.05]);
      });
      this.hats.push(hat);
      this.scarves.push(scarf);
      holder.add(open, shut, hat);
      parent.add(holder, scarf);
      scarf.position.copy(holder.position);
      this.heads.push({ open, shut, holder, pose });
    };
    const withTail = (pose: Mood, parent: Group, x: number, z: number, n = 5) => {
      const parts: Group[] = [];
      let at: Group = parent;
      for (let i = 0; i < n; i++) {
        const joint = new Group();
        joint.position.set(i ? -0.17 : x, 0, i ? 0 : z);
        joint.add(mesh((k) => tailPiece(k, fur, i === n - 1)));
        at.add(joint);
        parts.push(joint);
        at = joint;
      }
      this.tails[pose] = parts;
    };

    const sit = new Group();
    sit.add(mesh((k) => sitting(k, fur)));
    withHead("sit", sit, ...(SIT_HEAD as unknown as [number, number, number]));
    withTail("sit", sit, -0.42, 0.1);

    const walk = new Group();
    this.torso.add(
      mesh((k) => {
        k.ball(fur.coat, [0, 0, 0.56], [0.46, 0.235, 0.235], 2);
        k.ball(fur.soft, [0.02, 0, 0.47], [0.36, 0.17, 0.17], 1);
      }),
    );
    for (const [x, y] of [[0.28, 0.12], [0.28, -0.12], [-0.29, 0.12], [-0.29, -0.12]]) {
      const leg = new Group();
      leg.position.set(x, y, 0.5);
      leg.add(
        mesh((k) => {
          k.tube(fur.coat, [0, 0, -0.44], 0.055, 0.082, 0.44, 8);
          k.ball(fur.soft, [0.03, 0, -0.45], [0.09, 0.066, 0.055], 1);
        }),
      );
      this.legs.push(leg);
      this.torso.add(leg);
    }
    withHead("walk", this.torso, 0.5, 0, 0.8);
    withTail("walk", this.torso, -0.44, 0.62);
    walk.add(this.torso);

    const sleep = new Group();
    sleep.add(
      mesh((k) => {
        k.ball(fur.coat, [0, 0, 0.2], [0.5, 0.36, 0.23], 2);
        k.ball(fur.coat, [-0.22, 0, 0.2], [0.32, 0.38, 0.24], 2);
        for (const s of [-1, 1]) k.ball(fur.soft, [0.42, s * 0.12, 0.055], [0.13, 0.075, 0.055], 1);
      }),
    );
    withHead("sleep", sleep, 0.42, 0, 0.27);
    withTail("sleep", sleep, -0.45, 0.09, 5);

    this.umbrella = mesh((k) => {
      k.rod("#5b4632", [0, 0, 0.3], [0, 0, 1.95], 0.02, 6);
      for (let i = 0; i < 8; i++) {
        const [a, b] = [(i / 8) * Math.PI * 2, ((i + 1) / 8) * Math.PI * 2];
        const rim = (t: number, r: number, z: number): [number, number, number] => [Math.cos(t) * r, Math.sin(t) * r, z];
        const color = i % 2 ? "#ffffff" : "#d3202e";
        k.faces(color, [[rim(a, 0.72, 1.62), rim(b, 0.72, 1.62), rim(b, 0.42, 1.86), rim(a, 0.42, 1.86)], [rim(a, 0.42, 1.86), rim(b, 0.42, 1.86), [0, 0, 1.97]]]);
      }
    });
    this.umbrella.position.set(0.02, 0.24, 0);
    this.umbrella.rotation.set(-0.12, 0.1, 0);

    this.poses = { sit, walk, sleep };
    this.root.add(sit, walk, sleep, this.umbrella);
  }

  /** Haritada gece de seçilsin. */
  light(night: number) {
    // Fenerin sıcak ışığı üstüne vurur; koyu sokakta siluet değil, kedi görünür.
    this.material.color.setRGB(1.05 + night * 2.5, 1.05 + night * 2.1, 1.05 + night * 1.6);
  }

  /** Sevildi: gözlerini kapatıp zıplar. */
  stroke() {
    this.hop = 1;
    this.pet = 1.6;
  }

  update(time: number, dt: number, mood: Mood, pace: number, look: { yaw: number; tilt: number }, wear: Wear) {
    for (const [name, group] of Object.entries(this.poses)) group.visible = name === mood;
    for (const h of this.hats) h.visible = wear.hat;
    for (const s of this.scarves) s.visible = wear.scarf && mood !== "sleep";
    this.umbrella.visible = wear.umbrella && mood !== "walk";
    this.umbrella.position.z = mood === "sleep" ? -0.55 : 0;

    this.pet = Math.max(0, this.pet - dt);
    this.hop = Math.max(0, this.hop - dt * 2.2);
    this.root.position.z = Math.sin(this.hop * Math.PI) * 0.28;

    const k = 1 - Math.exp(-dt * 7);
    this.look.yaw += (look.yaw - this.look.yaw) * k;
    this.look.tilt += (look.tilt - this.look.tilt) * k;
    const blink = time % 4.3 < 0.13 || (time + 1.9) % 11 < 0.13;
    const shut = mood === "sleep" || this.pet > 0 || blink;
    for (const h of this.heads) {
      h.open.visible = !shut;
      h.shut.visible = shut;
      const breathe = Math.sin(time * 1.7) * 0.012;
      if (h.pose === "sleep") h.holder.rotation.set(0.25, 0.2, 0.15);
      else h.holder.rotation.set(this.pet > 0 ? Math.sin(time * 9) * 0.12 : 0, this.look.tilt + breathe, this.look.yaw * (h.pose === "walk" ? 0.4 : 1));
    }

    this.tails.sit?.forEach((j, i) => {
      j.rotation.set(0, i ? 0.12 : 0.05, (i ? 0.34 : -0.3) + Math.sin(time * 1.6 - i * 0.7) * 0.2);
    });
    this.tails.walk?.forEach((j, i) => {
      j.rotation.set(0, i ? 0.2 : 0.95, Math.sin(time * 4 - i * 0.6) * 0.14);
    });
    this.tails.sleep?.forEach((j, i) => j.rotation.set(0, 0, i ? 0.5 : -0.5));

    const step = time * (5 + pace * 6);
    this.legs.forEach((leg, i) => (leg.rotation.y = Math.sin(step + (i === 0 || i === 3 ? 0 : Math.PI)) * (0.4 + pace * 0.35)));
    this.torso.position.z = Math.abs(Math.sin(step)) * 0.035 * (1 + pace);
    this.poses.sleep.scale.z = 1 + Math.sin(time * 1.4) * 0.03;
  }
}

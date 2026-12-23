/** Yol arkadaşı kedi: yürür, pati izi bırakır, yoldaki balıkları toplar, gelen aracın tavanına zıplar. */
import {
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import { Cat, type Wear } from "./cat";
import { Kit } from "./kit";
import { clamp, deckHeight, type Frame, steps, toWorld } from "./space";

export interface Walk {
  lon: number;
  lat: number;
  /** Yürüdüğü yön, radyan; doğudan saat yönünün tersine. */
  angle: number;
  moving: boolean;
}
/** Aracın o anki duruşu; kedi tavanına oturur. */
export interface Perch {
  x: number;
  y: number;
  z: number;
  angle: number;
  scale: number;
  length: number;
  /** Tavanın yerden yüksekliği ve öne kayma, aracın kendi metresiyle. */
  roof: number;
  ahead: number;
}

const PRINTS = 90;
const TREATS = 14;

export class Traveller {
  readonly group = new Group();
  walk: Walk | null = null;
  perch: Perch | null = null;
  tone = new Color("#d3202e");
  /** Bu parçanın sonu: orada göğe uzanan bir ışık durur. */
  goal: { lon: number; lat: number } | null = null;

  /** Yürünen yolun köşeleri; balıklar bunun üstüne dizilir. */
  route: [lon: number, lat: number][] | null = null;

  private beam: Mesh<PlaneGeometry, ShaderMaterial>;
  private glow = 0;
  private spot = new Vector3();
  private fish: InstancedMesh;
  /** Yürünen parçadaki balıklar; `eaten` toplanma anından bu yana geçen saniye, -1 duruyor. */
  private treats: { x: number; y: number; eaten: number }[] = [];
  private course = "";

  private cat = new Cat("sarman");
  private holder = new Group();
  private ring: Mesh<CircleGeometry, ShaderMaterial>;
  private prints: InstancedMesh;
  private pos = new Vector3();
  private from = new Vector3();
  private size = 1;
  private jump = 1;
  private mode: "walk" | "ride" | null = null;
  private turn = 0;

  constructor() {
    this.holder.add(this.cat.root);
    this.ring = new Mesh(
      new CircleGeometry(1, 48),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: DoubleSide,
        uniforms: { time: { value: 0 }, tone: { value: new Vector3() }, night: { value: 0 } },
        vertexShader: "varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `uniform float time, night; uniform vec3 tone; varying vec2 vAt;
          void main() {
            float d = length(vAt), t = fract(time * 0.55), u = fract(time * 0.55 + 0.5);
            float a = smoothstep(0.07, 0.0, abs(d - t)) * (1.0 - t) * 0.8 + smoothstep(0.07, 0.0, abs(d - u)) * (1.0 - u) * 0.8;
            a += smoothstep(0.62, 0.0, d) * 0.28;
            // Gece kedinin çevresinde fener ışığı
            float lamp = pow(max(0.0, 1.0 - d), 1.6) * night;
            gl_FragColor = vec4(mix(mix(tone, vec3(1.0), 0.18), vec3(1.0, 0.8, 0.5), clamp(lamp * 1.4, 0.0, 0.85)), clamp(a + lamp * 0.62, 0.0, 1.0));
          }`,
      }),
    );
    this.ring.renderOrder = 0.5;
    const paw = new Kit().tube("#5b4632", [-0.02, 0, 0], 0.1, 0.1, 0.012, 10);
    for (const [x, y] of [[0.1, 0.09], [0.14, 0.03], [0.14, -0.03], [0.1, -0.09]]) paw.tube("#5b4632", [x, y, 0], 0.034, 0.034, 0.012, 7);
    this.prints = new InstancedMesh(paw.done(), new MeshBasicMaterial({ color: "#5b4632", transparent: true, opacity: 0.55, depthWrite: false }), PRINTS);
    this.prints.count = 0;
    this.prints.frustumCulled = false;
    this.prints.renderOrder = 0.6;
    this.beam = new Mesh(
      new PlaneGeometry(2, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: { time: { value: 0 }, tone: { value: new Vector3() }, power: { value: 0 } },
        vertexShader: "varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        // Ortası parlak, kenarı ve tepesi eriyen bir ışık; içinden yukarı doğru halkalar akar.
        fragmentShader: `uniform float time, power; uniform vec3 tone; varying vec2 vAt;
          void main() {
            float x = vAt.x * vAt.x, up = vAt.y;
            float band = smoothstep(0.8, 1.0, sin((up + x * 0.012) * 30.0 - time * 3.0));
            float core = exp(-x * 26.0), halo = exp(-x * 4.5) - 0.011;
            float a = (core * 0.85 + halo * (0.42 + band * 0.3)) * pow(1.0 - up, 1.25) * power;
            gl_FragColor = vec4(mix(tone, vec3(1.0), core * 0.55 + band * 0.25), clamp(a, 0.0, 1.0));
          }`,
      }),
    );
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 0.7;
    const food = new Kit()
      .ball("#8fd6f2", [0, 0, 0], [0.5, 0.13, 0.24], 2)
      .box("#ffb648", [-0.58, 0, -0.16], [0.2, 0.07, 0.34], [0.5, 1])
      .box("#ffb648", [0.02, 0, 0.18], [0.24, 0.05, 0.14], 0.5)
      .ball("#ffffff", [0.32, 0.1, 0.05], 0.055, 1)
      .ball("#ffffff", [0.32, -0.1, 0.05], 0.055, 1)
      .done();
    this.fish = new InstancedMesh(food, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: "#2b86ad" }), TREATS);
    this.fish.count = 0;
    this.fish.frustumCulled = false;
    this.group.add(this.ring, this.prints, this.holder, this.beam, this.fish);
    this.group.visible = false;
  }

  /** Yeni yolculuk: eski izler silinir. */
  begin(tone: string) {
    this.tone.set(tone);
    this.steps = [];
    this.mode = null;
    this.jump = 1;
    this.goal = null;
    this.glow = 0;
    this.course = "";
    this.treats = [];
  }
  end() {
    this.walk = null;
    this.perch = null;
    this.mode = null;
    this.goal = null;
  }
  wave() {
    this.cat.stroke();
  }

  update(f: Frame, dt: number, wear: Wear): boolean {
    const { walk, perch } = this;
    this.group.visible = !!(walk || perch);
    if (!this.group.visible) return false;
    const mode = perch ? "ride" : "walk";
    const target = new Vector3();
    let size: number;
    let angle: number;
    if (perch) {
      const { x, y, z, scale } = perch;
      target.set(x + Math.cos(perch.angle) * perch.ahead * scale, y + Math.sin(perch.angle) * perch.ahead * scale, z + perch.roof * scale);
      size = Math.max(scale * 1.75, 27 * f.mpp);
      angle = perch.angle;
    } else {
      const [x, y] = toWorld(walk!.lon, walk!.lat);
      target.set(x, y, 0);
      size = Math.max(1.5, steps([[14, 30], [16, 44], [18, 74], [19, 96]], f.zoom) * f.mpp * 0.72);
      angle = walk!.angle;
    }
    if (this.mode === null) {
      this.pos.copy(target);
      this.size = size;
      this.turn = angle;
    } else if (this.mode !== mode) {
      this.from.copy(this.pos);
      this.jump = 0;
    }
    this.mode = mode;
    this.jump = f.motion ? Math.min(1, this.jump + dt / 0.72) : 1;
    const k = this.jump * this.jump * (3 - 2 * this.jump);
    if (this.jump < 1) {
      this.pos.lerpVectors(this.from, target, k);
      this.pos.z += Math.sin(this.jump * Math.PI) * size * 2.1;
    } else this.pos.copy(target);
    this.size += (size - this.size) * (1 - Math.exp(-dt * 6));
    const gap = ((angle - this.turn + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.turn += gap * (1 - Math.exp(-dt * 8));

    this.holder.position.copy(this.pos);
    this.holder.scale.setScalar(this.size);
    this.holder.rotation.z = this.turn;
    const moving = mode === "walk" && walk!.moving && this.jump === 1;
    this.cat.light(f.night);
    this.cat.update(f.motion ? f.time : 0.8, dt, moving || this.jump < 1 ? "walk" : "sit", moving ? 0.8 : 0, { yaw: Math.sin(f.time * 0.6) * 0.4, tilt: -0.05 }, wear);

    this.ring.material.uniforms.time.value = f.motion ? f.time % 600 : 0.6;
    this.ring.material.uniforms.night.value = f.night;
    const tone = this.tone.clone().convertLinearToSRGB();
    this.ring.material.uniforms.tone.value.set(tone.r, tone.g, tone.b);
    const reach = perch ? perch.length * 0.95 : this.size * (1.25 + f.night * 0.75);
    this.ring.position.set(perch ? perch.x : target.x, perch ? perch.y : target.y, (perch ? perch.z : 0) + 0.15);
    this.ring.scale.setScalar(reach);

    // İzler yürürken okunur; araçta uzaklaşınca silinir.
    (this.prints.material as MeshBasicMaterial).opacity += ((perch ? 0 : 0.5) - (this.prints.material as MeshBasicMaterial).opacity) * (1 - Math.exp(-dt * 2.2));
    if (moving) this.print(target, angle);
    this.stamp();
    this.shine(f, dt, tone);
    this.feed(f, dt, mode === "walk" && walk!.moving ? target : null);
    return true;
  }

  /** Varılacak durağın ışığı; yaklaşınca söner. */
  private shine(f: Frame, dt: number, tone: Color) {
    const { goal, beam } = this;
    let want = 0;
    if (goal) {
      const [x, y] = toWorld(goal.lon, goal.lat);
      const far = Math.hypot(x - this.spot.x, y - this.spot.y);
      // Başka durağa geçerken ışık yerinde söner, yenisinde yanar.
      if (far > 1 && this.glow < 0.05) this.spot.set(x, y, deckHeight(x, y));
      const near = Math.hypot(x - this.pos.x, y - this.pos.y);
      want = far > 1 ? 0 : clamp((near - this.size * 0.8) / (this.size * 2.4), 0, 1);
    }
    this.glow += (want - this.glow) * (1 - Math.exp(-dt * (f.motion ? 5 : 60)));
    beam.visible = this.glow > 0.02;
    if (!beam.visible) return;
    const wide = Math.max(9, 26 * f.mpp);
    beam.position.copy(this.spot);
    // Işık düz bir yüzeydir, hep kameraya döner.
    beam.rotation.z = (-f.bearing * Math.PI) / 180;
    beam.scale.set(wide, wide, Math.max(110, 250 * f.mpp));
    const u = beam.material.uniforms;
    u.time.value = f.motion ? f.time % 600 : 0;
    u.power.value = this.glow * (0.8 + f.night * 0.2);
    u.tone.value.set(tone.r, tone.g, tone.b);
  }

  /** Kedinin önünde kalan yol: [x, y, buraya kadar metre]. */
  private ahead(at: Vector3, end: [number, number]): [number, number, number][] {
    const corners = (this.route ?? []).map(([lon, lat]) => toWorld(lon, lat));
    // En yakın köşeden sonrası henüz yürünmedi.
    let near = 0;
    corners.forEach((p, i) => {
      if (Math.hypot(p[0] - at.x, p[1] - at.y) < Math.hypot(corners[near][0] - at.x, corners[near][1] - at.y)) near = i;
    });
    const out: [number, number, number][] = [[at.x, at.y, 0]];
    for (const [x, y] of [...corners.slice(near + 1), end]) {
      const last = out[out.length - 1];
      const l = Math.hypot(x - last[0], y - last[1]);
      if (l > 0.5) out.push([x, y, last[2] + l]);
    }
    if (out.length < 2) out.push([end[0], end[1], 1]);
    return out;
  }

  /** Yürürken yola dizilen balıklar: kedi yanına gelince zıplayıp kaybolur. */
  private feed(f: Frame, dt: number, at: Vector3 | null) {
    const { goal, fish } = this;
    if (at && goal) {
      const key = `${goal.lon},${goal.lat}`;
      // Kamera inerken kedi haritaya göre dev görünür; balıklar yere yaklaşınca dizilir.
      if (key !== this.course && this.size < 45) {
        this.course = key;
        const path = this.ahead(at, toWorld(goal.lon, goal.lat));
        const all = path[path.length - 1][2];
        const n = Math.round(clamp(all / 28, 3, TREATS));
        this.treats = Array.from({ length: n }, (_, i) => {
          const d = (all * (i + 0.8)) / (n + 0.4);
          const k = Math.max(1, path.findIndex((p) => p[2] >= d));
          const [a, b] = [path[k - 1], path[k]];
          const r = (d - a[2]) / (b[2] - a[2] || 1);
          return { x: a[0] + (b[0] - a[0]) * r, y: a[1] + (b[1] - a[1]) * r, eaten: -1 };
        });
      }
    } else if (!at) this.course = "";
    if (at && goal && `${goal.lon},${goal.lat}` !== this.course) this.treats = [];
    fish.count = this.treats.length;
    fish.visible = !!at && fish.count > 0;
    if (!fish.visible) return;
    const m = new Matrix4();
    const reach = this.size * 0.55;
    this.treats.forEach((x, i) => {
      if (x.eaten < 0 && Math.hypot(x.x - at!.x, x.y - at!.y) < reach) x.eaten = 0;
      else if (x.eaten >= 0) x.eaten += dt;
      const gone = clamp(x.eaten / 0.34, 0, 1);
      const scale = this.size * 0.36 * (1 + gone * 0.5) * (1 - gone ** 3);
      const beat = f.motion ? f.time * 2.6 - i * 0.7 : 0;
      m.makeRotationZ(this.turn + Math.sin(beat * 0.6) * 0.5).scale(new Vector3(scale, scale, scale));
      m.setPosition(x.x, x.y, this.size * (0.5 + Math.sin(beat) * 0.07 + gone * 0.7));
      fish.setMatrixAt(i, m);
    });
    fish.instanceMatrix.needsUpdate = true;
  }

  private steps: { x: number; y: number; angle: number; side: number }[] = [];
  private print(at: Vector3, angle: number) {
    const last = this.steps[this.steps.length - 1];
    if (last && Math.hypot(last.x - at.x, last.y - at.y) < this.size * 0.62) return;
    this.steps.push({ x: at.x, y: at.y, angle, side: last ? -last.side : 1 });
    if (this.steps.length > PRINTS) this.steps.shift();
  }
  /** İzler kediyle birlikte büyür küçülür; kamera inerken ilk adımlar dev kalmasın. */
  private stamp() {
    const m = new Matrix4();
    const paw = new Vector3(this.size * 0.92, this.size * 0.92, 1);
    this.steps.forEach((p, i) => {
      m.makeRotationZ(p.angle).scale(paw);
      m.setPosition(p.x - Math.sin(p.angle) * p.side * this.size * 0.16, p.y + Math.cos(p.angle) * p.side * this.size * 0.16, 0.12);
      this.prints.setMatrixAt(i, m);
    });
    this.prints.count = this.steps.length;
    this.prints.instanceMatrix.needsUpdate = true;
  }
}

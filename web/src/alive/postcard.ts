/**
 * Yerlerin 3D maket kartları: listede küçük resim, yer sayfasında elle çevrilen maket.
 * Bütün kartlar tek bir gizli tuvalde çizilir; tarayıcının bağlam sınırına takılmaz.
 */
import {
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { buildFishermen, buildLandmark, buildSpan } from "./landmarks";
import { spotOf } from "./sights";
import { SPANS } from "./spans";

const paint = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });

/** Suyun içinde duranların kaidesi deniz, ötekilerinki çimen. */
const ON_WATER = new Set(["kiz-kulesi", "galata-koprusu", "halic-koprusu", "moda-iskelesi", "bogazici-koprusu", "fsm-koprusu", "yss-koprusu"]);
const ON_GRASS = new Set(["gulhane", "emirgan", "yildiz", "arboretum", "hidiv", "pierre-loti", "camlica-tepesi", "fenerbahce-feneri", "sabanci", "yoros", "miniaturk", "heybeliada", "aya-yorgi", "rumeli-hisari", "yedikule"]);

let shade: CanvasTexture | null = null;
function softShadow() {
  if (shade) return shade;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const fade = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  fade.addColorStop(0, "rgba(20,30,50,0.55)");
  fade.addColorStop(0.6, "rgba(20,30,50,0.22)");
  fade.addColorStop(1, "rgba(20,30,50,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return (shade = new CanvasTexture(canvas));
}

/** Yuvarlak kaidenin üstünde duran maket; yarıçapı 1. */
function diorama(id: string): Group {
  const root = new Group();
  const span = SPANS.find((s) => s.id === id);
  const model = new Group();
  if (span) {
    const { solid, cables } = buildSpan({ ...span, half: span.main * 1.16, ramp: 1 }, 5, false);
    model.add(new Mesh(solid, paint), new Mesh(cables, paint));
  } else {
    model.add(new Mesh(buildLandmark(spotOf(id), true), paint));
    if (id === "galata-koprusu") model.add(new Mesh(buildFishermen(60), paint));
  }
  let [x0, x1, y0, y1, top] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  for (const m of model.children as Mesh[]) {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!;
    [x0, x1, y0, y1, top] = [Math.min(x0, b.min.x), Math.max(x1, b.max.x), Math.min(y0, b.min.y), Math.max(y1, b.max.y), Math.max(top, b.max.z)];
  }
  const flat = Math.hypot(x1 - x0, y1 - y0) / 2;
  const scale = 0.97 / Math.max(flat, top * 0.5);
  model.scale.setScalar(scale);
  model.position.set((-(x0 + x1) / 2) * scale, (-(y0 + y1) / 2) * scale, 0);
  root.add(model);

  const water = ON_WATER.has(id);
  const colors = water ? ["#8cc4d8", "#5f9fb8"] : ON_GRASS.has(id) ? ["#a9cf98", "#7d9f6c"] : ["#ece2cf", "#c9b998"];
  const base = new Mesh(new CylinderGeometry(1.03, 1, 0.1, 64), new MeshStandardMaterial({ color: colors[0], roughness: water ? 0.25 : 0.95 }));
  base.rotation.x = Math.PI / 2;
  base.position.z = -0.052;
  const foot = new Mesh(new CylinderGeometry(0.99, 0.95, 0.06, 64), new MeshLambertMaterial({ color: colors[1] }));
  foot.rotation.x = Math.PI / 2;
  foot.position.z = -0.13;
  const contact = new Mesh(new CircleGeometry(Math.min(0.96, Math.max(0.3, flat * scale * 1.02)), 40), new MeshBasicMaterial({ map: softShadow(), transparent: true, depthWrite: false }));
  contact.position.set(0.05, 0.05, 0.004);
  root.add(base, foot, contact);
  root.userData.top = top * scale;
  return root;
}

class Studio {
  private renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  private scene = new Scene();
  private camera = new PerspectiveCamera(26, 1, 0.1, 30);
  private sun = new DirectionalLight("#fff2dc", 2.9);
  private air = new HemisphereLight("#ffffff", "#d9c7ae", 2);
  private stage = new Group();
  private known = new Map<string, Group>();

  constructor() {
    this.sun.position.set(-2.4, -2.6, 3.4);
    this.scene.add(this.sun, this.air, this.stage);
    this.camera.up.set(0, 0, 1);
  }

  model(id: string): Group {
    let group = this.known.get(id);
    if (!group) this.known.set(id, (group = diorama(id)));
    // Geometriler ucuz ama sınırsız değil: en son kullanılan otuz maket tutulur.
    this.known.delete(id);
    this.known.set(id, group);
    if (this.known.size > 30) {
      const [old, model] = this.known.entries().next().value!;
      model.traverse((o) => (o as Mesh).geometry?.dispose());
      this.known.delete(old);
    }
    return group;
  }

  draw(id: string, w: number, h: number, turn: number, tilt: number, night: boolean): HTMLCanvasElement {
    const { renderer, camera, stage } = this;
    const group = this.model(id);
    renderer.setSize(w, h, false);
    stage.clear();
    stage.add(group);
    stage.rotation.z = turn;
    const top: number = group.userData.top;
    const aspect = w / h;
    // Maket çerçeveye boyuna ve enine sığsın.
    const away = Math.max(2.16 / Math.min(1.12, aspect * 0.94), 0.95 + top * 1.42) / Math.tan((13 * Math.PI) / 180) / 1.98;
    camera.aspect = aspect;
    const aim = Math.min(0.85, top * 0.44) - 0.04;
    camera.position.set(0, -Math.cos(tilt) * away, aim + Math.sin(tilt) * away);
    camera.lookAt(0, 0, aim);
    camera.updateProjectionMatrix();
    this.sun.color.set(night ? "#b9c8ff" : "#fff2dc");
    this.sun.intensity = night ? 1.9 : 2.9;
    this.air.color.set(night ? "#8fa3d0" : "#ffffff");
    this.air.groundColor.set(new Color(night ? "#ffb066" : "#d9c7ae"));
    this.air.intensity = night ? 2.1 : 2;
    renderer.render(this.scene, camera);
    return renderer.domElement;
  }
}
let studio: Studio | null = null;
const room = () => (studio ??= new Studio());

const cards = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

/** Küçük resim; aynı anda biri çizilir, her çizimden sonra tarayıcı nefes alır. */
export function thumbnail(id: string, night: boolean): Promise<string> {
  const key = `${id}|${night}`;
  let card = cards.get(key);
  if (!card) {
    card = queue.then(async () => {
      await new Promise((r) => (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 8)))(r as () => void));
      const canvas = room().draw(id, 360, 300, 0.5, 0.42, night);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.9));
      return blob ? URL.createObjectURL(blob) : "";
    });
    queue = card.catch(() => {});
    cards.set(key, card);
  }
  return card;
}

/** Yer sayfasındaki büyük maket: kendi yavaşça döner, sürüklenince elle çevrilir. */
export function showcase(canvas: HTMLCanvasElement, id: string, night: () => boolean): () => void {
  const g = canvas.getContext("2d")!;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let [turn, speed, tilt, frame, last, held] = [0.5, 0.22, 0.4, 0, performance.now(), false];
  let [px, py] = [0, 0];
  let dirty = true;
  const down = (e: PointerEvent) => {
    held = true;
    [px, py] = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!held) return;
    turn += (e.clientX - px) * 0.011;
    speed = Math.max(-3, Math.min(3, (e.clientX - px) * 0.5));
    tilt = Math.min(1.25, Math.max(0.08, tilt + (e.clientY - py) * 0.006));
    [px, py] = [e.clientX, e.clientY];
    dirty = true;
  };
  const up = () => (held = false);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    if (now - last < 15) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!held && !calm) {
      speed += (0.22 - speed) * Math.min(1, dt * 1.6);
      turn += speed * dt;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    const dpr = Math.min(2, devicePixelRatio);
    const [w, h] = [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)];
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    const picture = room().draw(id, w, h, turn, tilt, night());
    g.clearRect(0, 0, w, h);
    g.drawImage(picture, 0, 0);
  };
  frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
  };
}

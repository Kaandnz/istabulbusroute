/** Maskotun kendi küçük tuvali: haritayı yeniden çizdirmeden yaşar, saat çubuğunun üstünde dolaşır. */
import { DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { clock, DAY_SECONDS } from "../clock";
import { Cat, type Mood } from "./cat";
import { skyNow } from "./sky";
import { newYear } from "./state";

const WIDTH = 132;
const HEIGHT = 112;
const NAP_AFTER = 75; // sn, kimse dokunmazsa uyur

export interface Mascot {
  /** Sevildi. */
  stroke(): void;
  destroy(): void;
}

export function startMascot(
  canvas: HTMLCanvasElement,
  options: {
    /** Kedinin gezebileceği aralık, piksel. */
    range: () => [from: number, to: number];
    onMove: (x: number) => void;
    onMood: (mood: Mood) => void;
    /** Menü açıkken yerinde oturur. */
    held: () => boolean;
  },
): Mascot {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(WIDTH, HEIGHT, false);
  const scene = new Scene();
  const camera = new PerspectiveCamera(24, WIDTH / HEIGHT, 0.1, 20);
  camera.position.set(0, -5.05, 1.35);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 0.93);
  const sun = new DirectionalLight("#fff4e2", 1.9);
  sun.position.set(-1.6, -4, 3);
  scene.add(sun, new HemisphereLight("#ffffff", "#e6d8c6", 2.4));
  const cat = new Cat("sarman");
  scene.add(cat.root);

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const begun = performance.now();
  let last = begun;
  let drawn = 0;
  let frame = 0;
  let mood: Mood = "sit";
  let x = Number.NaN;
  let target = Number.NaN;
  let pace = 0;
  let facing = -Math.PI / 2;
  let turn = facing;
  let touched = begun;
  let nextIdea = begun + 9000;
  let lastClock = clock.now();
  const pointer = { x: innerWidth / 2, y: innerHeight / 2 };

  const onPointer = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    touched = performance.now();
  };
  addEventListener("pointermove", onPointer, { passive: true });

  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    // Otururken 30 kare yeter; yürürken akıcı olsun.
    if (now - drawn < (mood === "walk" ? 14 : 31)) return;
    drawn = now;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const [from, to] = options.range();
    if (Number.isNaN(x)) x = target = from + (to - from) * 0.18;

    // Zaman kaydırılınca kedi de o yöne koşar.
    const t = clock.now();
    let jump = t - lastClock - dt * clock.rate;
    if (jump > DAY_SECONDS / 2) jump -= DAY_SECONDS;
    if (jump < -DAY_SECONDS / 2) jump += DAY_SECONDS;
    lastClock = t;
    if (Math.abs(jump) > 90 && !calm && !options.held()) {
      target = x + Math.sign(jump) * 90;
      pace = 1;
      touched = now;
    } else if (now > nextIdea && mood === "sit" && !options.held() && !calm) {
      nextIdea = now + 11000 + (now % 9000);
      if (now % 10 < 5) {
        target = from + ((now * 7.3) % 1000) * 0.001 * (to - from);
        pace = 0.15;
      }
    }
    target = Math.min(to, Math.max(from, target));
    if (options.held()) target = x;
    x = Math.min(to, Math.max(from, x));

    const gap = target - x;
    const hour = t / 3600;
    const sleepy = (hour < 5.5 && now - touched > 9000) || now - touched > NAP_AFTER * 1000;
    let next: Mood = mood;
    if (Math.abs(gap) > 2) {
      next = "walk";
      x += Math.sign(gap) * Math.min(Math.abs(gap), dt * (34 + pace * 150));
      facing = gap > 0 ? -0.24 : -Math.PI + 0.24;
    } else {
      next = sleepy && !options.held() ? "sleep" : "sit";
      facing = next === "sleep" ? -0.5 : -Math.PI / 2 + 0.3;
      if (mood === "walk") pace = 0;
    }
    if (next !== mood) options.onMood((mood = next));
    turn += (facing - turn) * (1 - Math.exp(-dt * 10));
    cat.root.rotation.z = turn;
    options.onMove(x);

    const box = canvas.getBoundingClientRect();
    const dx = pointer.x - (box.left + box.width / 2);
    const dy = pointer.y - (box.top + box.height * 0.45);
    const look = {
      yaw: Math.max(-0.85, Math.min(0.85, dx / 420)) - (mood === "sit" ? 0.3 : 0),
      tilt: Math.max(-0.4, Math.min(0.35, dy / 700)),
    };
    const { sky } = skyNow(t);
    const time = calm ? 0.8 : (now - begun) / 1000;
    cat.update(time, dt, mood, pace, look, { hat: newYear().week, umbrella: sky === "rain", scarf: sky === "snow" });
    renderer.render(scene, camera);
  };
  frame = requestAnimationFrame(loop);

  return {
    stroke() {
      touched = performance.now();
      cat.stroke();
    },
    destroy() {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", onPointer);
      renderer.dispose();
      renderer.forceContextLoss(); // kendi küçük tuvali; bağlam sayısı sınırlı
    },
  };
}

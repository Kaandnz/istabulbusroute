/** Şehrin bir gününü video olarak kaydeder: harita + saat + yoldaki araç eğrisi. */
import { clock, DAY_SECONDS } from "../clock";
import type { MapController } from "./MapController";

const [W, H] = [1280, 720];
const FPS = 30;
const BEGIN = 4 * 3600; // Gün 04:00'te başlar: şehir uyurken

/** H.264 her yerde açılır; desteklemeyen tarayıcı webm kaydeder. */
const TYPES = [
  "video/mp4;codecs=avc1.640028",
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm",
];

export const canRecord = () =>
  typeof MediaRecorder !== "undefined" && TYPES.some((t) => MediaRecorder.isTypeSupported(t));

export interface Recording {
  cancel(): void;
  /** Kayıt bitince video; iptal edilirse null. */
  done: Promise<{ blob: Blob; extension: string } | null>;
}

export function recordDay(
  map: MapController,
  options: {
    seconds: number;
    title: string;
    subtitle: string;
    vehicles: string;
    /** Günün eşit aralıklarında yoldaki araç sayısı. */
    counts: Uint16Array;
    onProgress(k: number): void;
  },
): Recording {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [W, H];
  const g = canvas.getContext("2d", { alpha: false })!;
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))!;
  const recorder = new MediaRecorder(canvas.captureStream(FPS), {
    mimeType: type,
    videoBitsPerSecond: 12_000_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const { counts } = options;
  const peak = Math.max(1, ...counts);
  const number = new Intl.NumberFormat(document.documentElement.lang || "tr");
  let light = 1;
  const unlight = map.onDaylight((k) => (light = k));

  const paint = () => {
    const source = map.canvas();
    const scale = Math.max(W / source.width, H / source.height);
    const [sw, sh] = [W / scale, H / scale];
    g.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, W, H);

    const now = clock.now();
    const night = light < 0.5;
    const [ink, back, line] = night
      ? ["#ffffff", "rgba(9,14,17,", "#f0a000"]
      : ["#15252d", "rgba(255,255,255,", "#cf1f2e"];
    const shade = g.createLinearGradient(0, H - 210, 0, H);
    shade.addColorStop(0, `${back}0)`);
    shade.addColorStop(0.55, `${back}0.86)`);
    shade.addColorStop(1, `${back}0.95)`);
    g.fillStyle = shade;
    g.fillRect(0, H - 210, W, 210);

    const h = Math.floor(now / 3600);
    const m = Math.floor(now / 60) % 60;
    g.fillStyle = ink;
    g.textBaseline = "alphabetic";
    g.font = '600 84px "Barlow Semi Condensed", sans-serif';
    g.fillText(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`, 40, H - 40);
    g.font = "600 22px Barlow, sans-serif";
    g.fillText(options.title, 290, H - 82);
    const at = Math.floor((now / DAY_SECONDS) * counts.length) % counts.length;
    g.font = "400 19px Barlow, sans-serif";
    g.fillText(`${number.format(counts[at])} ${options.vehicles}, ${options.subtitle}`, 290, H - 54);

    // Kayıt 04:00'te başladığı için eğri de oradan başlar.
    const [x0, x1, y0, y1] = [720, W - 40, H - 100, H - 46];
    const first = Math.floor((BEGIN / DAY_SECONDS) * counts.length);
    g.beginPath();
    for (let i = 0; i <= counts.length; i++) {
      const v = counts[(first + i) % counts.length] / peak;
      g.lineTo(x0 + ((x1 - x0) * i) / counts.length, y1 - (y1 - y0) * v);
    }
    g.strokeStyle = line;
    g.lineWidth = 3;
    g.lineJoin = "round";
    g.stroke();
    const x = x0 + (x1 - x0) * (((now - BEGIN + DAY_SECONDS) % DAY_SECONDS) / DAY_SECONDS);
    g.fillStyle = ink;
    g.fillRect(x - 1.5, y0 - 10, 3, y1 - y0 + 16);

    g.font = "400 13px Barlow, sans-serif";
    g.textAlign = "right";
    g.globalAlpha = 0.75;
    g.fillText("İBB Açık Veri, OpenFreeMap © OpenMapTiles © OpenStreetMap", W - 40, H - 16);
    g.globalAlpha = 1;
    g.textAlign = "left";
  };

  let cancelled = false;
  let finish = () => {};
  const done = new Promise<{ blob: Blob; extension: string } | null>((resolve) => {
    recorder.onstop = () => {
      unlight();
      offRender();
      clock.goLive();
      const extension = type.includes("mp4") ? "mp4" : "webm";
      resolve(cancelled ? null : { blob: new Blob(chunks, { type: type.split(";")[0] }), extension });
    };
  });
  // Harita tuvali yalnızca çizim olayının içindeyken okunabilir.
  const offRender = map.onRender(paint);

  clock.seek(BEGIN);
  clock.setRate(DAY_SECONDS / options.seconds);
  recorder.start(1000);
  const begun = performance.now();
  const tick = setInterval(() => {
    const k = (performance.now() - begun) / (options.seconds * 1000);
    options.onProgress(Math.min(1, k));
    if (k >= 1) finish();
  }, 100);
  finish = () => {
    clearInterval(tick);
    if (recorder.state !== "inactive") recorder.stop();
  };
  return {
    cancel() {
      cancelled = true;
      finish();
    },
    done,
  };
}

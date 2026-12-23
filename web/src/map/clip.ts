/** Yolculuğun 10 saniyelik dikey videosu: harita yeniden oynar, üstüne nereye ve kaç dakika olduğu yazılır. */
import type { Trip } from "../components/Voyage";
import { t } from "../i18n";
import { inkOn, labelOf, lineOf } from "../lines";
import type { MapController } from "./MapController";
import type { Leg, VoyageStep } from "./voyage";

const [W, H] = [720, 1280];
export const CLIP_SECONDS = 10;
const TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
export const canClip = () => typeof MediaRecorder !== "undefined" && "captureStream" in HTMLCanvasElement.prototype && TYPES.some((x) => MediaRecorder.isTypeSupported(x));

/** @returns iptal edilirse ya da oynatılamazsa null */
export function recordTrip(map: MapController, trip: Trip, onProgress: (k: number) => void): { cancel: () => void; done: Promise<File | null> } {
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = canvas.getContext("2d", { alpha: false })!;
  const type = TYPES.find((x) => MediaRecorder.isTypeSupported(x))!;
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 7_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  let progress = 0;
  const rides = trip.legs.filter((l): l is Leg & { kind: "ride" } => l.kind === "ride");

  const paint = () => {
    const source = map.canvas();
    const scale = Math.max(W / source.width, H / source.height);
    const [sw, sh] = [W / scale, H / scale];
    g.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, W, H);
    for (const [y0, y1] of [[330, 0], [H - 360, H]]) {
      const shade = g.createLinearGradient(0, y0, 0, y1);
      shade.addColorStop(0, "rgba(8,16,26,0)");
      shade.addColorStop(1, "rgba(8,16,26,0.82)");
      g.fillStyle = shade;
      g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
    }
    g.fillStyle = "#fff";
    g.textBaseline = "alphabetic";
    g.font = '500 30px "Barlow", sans-serif';
    g.fillText(trip.from, 44, 92, W - 88);
    g.font = '600 62px "Barlow Semi Condensed", sans-serif';
    g.fillText(trip.to, 44, 158, W - 88);
    g.font = '600 120px "Barlow Semi Condensed", sans-serif';
    const minutes = String(trip.minutes);
    g.fillText(minutes, 44, H - 150);
    const wide = g.measureText(minutes).width;
    g.font = '600 44px "Barlow Semi Condensed", sans-serif';
    g.fillText(t("dk"), 56 + wide, H - 150);
    let x = W - 44;
    for (const ride of [...rides].reverse()) {
      const label = labelOf(lineOf(ride.line));
      g.font = '600 32px "Barlow Semi Condensed", sans-serif';
      const w = g.measureText(label).width + 32;
      x -= w;
      g.fillStyle = ride.color;
      g.beginPath();
      g.roundRect(x, H - 206, w, 54, 12);
      g.fill();
      g.fillStyle = inkOn(ride.color);
      g.fillText(label, x + 16, H - 168);
      x -= 10;
    }
    g.fillStyle = "rgba(255,255,255,0.28)";
    g.fillRect(44, H - 104, W - 88, 7);
    g.fillStyle = "#ffbf2e";
    g.fillRect(44, H - 104, (W - 88) * progress, 7);
    g.fillStyle = "rgba(255,255,255,0.86)";
    g.font = "500 24px Barlow, sans-serif";
    g.fillText(`istanbul3dmap.web.app · ${t("tarifeye göre")}`, 44, H - 56);
    g.textAlign = "right";
    g.font = "400 16px Barlow, sans-serif";
    g.fillText("İBB, OpenFreeMap © OpenMapTiles © OSM", W - 44, H - 26);
    g.textAlign = "left";
  };

  let ok = false;
  const done = new Promise<File | null>((resolve) => {
    recorder.onstop = () => {
      off();
      const name = `yolculuk.${type.includes("mp4") ? "mp4" : "webm"}`;
      resolve(ok ? new File(chunks, name, { type: type.split(";")[0] }) : null);
    };
  });
  const off = map.onRender(paint);
  const stop = () => recorder.state !== "inactive" && recorder.stop();
  const step = (s: VoyageStep) => {
    progress = s.progress;
    onProgress(s.progress);
  };
  recorder.start(500);
  const playing = map.play(trip.legs, step, (finished) => {
    ok = finished;
    progress = 1;
    // Varış karesi yarım saniye daha dursun.
    setTimeout(stop, finished ? 600 : 0);
  }, CLIP_SECONDS - 0.6);
  if (!playing) stop();
  return { cancel: () => map.leave(), done };
}

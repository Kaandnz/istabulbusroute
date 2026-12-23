/** Tepeden görünen araç simgeleri. Hepsi sağa bakar; türler renkten bağımsız, biçimden de ayırt edilir. */

import { DAY, NIGHT } from "../palette";
import { css, mixRgb } from "./style";

const ROW = 96;
const WIDTH = 460;

interface Icon {
  x: number;
  y: number;
  width: number;
  height: number;
  mask: boolean;
}

/** Hattın rengine boyanan gövdeler; altına aynı biçimin çerçevesi konur. */
export type Shape = "mini" | "train" | "tram" | "railcar" | "boat";

const canvas = document.createElement("canvas");

/** Simge haritası ve her simgenin yeri; bir kez çizilir. */
export function vehicleAtlas(): { url: string; icons: Record<string, Icon> } {
  const icons: Record<string, Icon> = {};
  const jobs: [name: string, width: number, mask: boolean, draw: (g: CanvasRenderingContext2D) => void][] = [];
  const box = (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number | number[],
    fill = "#fff",
  ) => {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  const hole = (g: CanvasRenderingContext2D, cut: () => void) => {
    g.globalCompositeOperation = "destination-out";
    cut();
    g.globalCompositeOperation = "source-over";
  };

  for (const night of [false, true]) {
    const palette = night ? NIGHT : DAY;
    for (const kind of ["bus", "metrobus"] as const) {
      jobs.push([`${kind}-${night ? "night" : "day"}`, 200, false, (g) => {
        box(g, 4, 12, 192, 72, [18, 26, 26, 18], night ? "#0B1216" : "#FFFFFF");
        // Gece gövde çizgiden açık olmalı, yoksa kendi rotasının üstünde kaybolur.
        const body = night ? css(mixRgb(palette[kind], "#FFFFFF", 0.5)) : palette[kind];
        box(g, 12, 20, 176, 56, [12, 20, 20, 12], body);
        box(g, 161, 26, 15, 44, [4, 12, 12, 4], night ? "#FFF3D2" : "#22323A");
        const vent = night ? "rgba(0,0,0,0.28)" : "rgba(255,255,255,0.34)";
        box(g, 34, 35, 40, 26, 6, vent);
        box(g, 96, 35, 40, 26, 6, vent);
      }]); // prettier-ignore
    }
  }

  // Aşağıdakiler beyaz çizilir; renk çizim sırasında verilir. Delikler alttaki çerçeveyi gösterir.
  const shape = (
    name: Shape,
    width: number,
    outline: (g: CanvasRenderingContext2D) => void,
    body: (g: CanvasRenderingContext2D) => void,
  ) => jobs.push([`${name}-edge`, width, true, outline], [`${name}-body`, width, true, body]);

  shape(
    "mini",
    136,
    (g) => box(g, 4, 12, 128, 72, [18, 30, 30, 18]),
    (g) => {
      box(g, 12, 20, 112, 56, [12, 24, 24, 12]);
      hole(g, () => box(g, 92, 27, 14, 42, [4, 12, 12, 4]));
    },
  );

  const cars = (g: CanvasRenderingContext2D, count: number, long: number, inset: number) => {
    const gap = 7;
    for (let c = 0; c < count; c++) {
      const x = 4 + c * (long + gap);
      const [tail, nose] = [c === 0 ? 20 : 6, c === count - 1 ? 34 : 6];
      box(g, x + inset, 16 + inset, long - inset * 2, 64 - inset * 2, [
        Math.max(3, tail - inset), Math.max(3, nose - inset),
        Math.max(3, nose - inset), Math.max(3, tail - inset),
      ]); // prettier-ignore
    }
  };
  const convoy = (name: Shape, count: number, long: number) => {
    const width = 8 + count * (long + 7) - 7;
    shape(
      name,
      width,
      (g) => {
        cars(g, count, long, 0);
        // Vagon aralarındaki körük: çerçeve bütün kalsın.
        box(g, 24, 24, width - 48, 48, 4);
      },
      (g) => {
        cars(g, count, long, 7);
        hole(g, () => {
          for (let c = 0; c < count; c++) box(g, 4 + c * (long + 7) + 20, 44, long - 40, 8, 4);
          box(g, width - 32, 34, 10, 28, [3, 10, 10, 3]);
        });
      },
    );
  };
  convoy("train", 4, 104);
  convoy("tram", 2, 104);
  // Uzak zumda tren: tek parça, uzunca hap. Vagonlar o boyda okunmaz.
  shape(
    "railcar",
    200,
    (g) => box(g, 4, 10, 192, 76, 38),
    (g) => box(g, 18, 24, 164, 48, 24),
  );

  const hull = (g: CanvasRenderingContext2D, inset: number) => {
    const [top, bottom, stern, bow] = [10 + inset, 86 - inset, 6 + inset, 256 - inset * 1.9];
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(stern + 12, top);
    g.lineTo(150, top);
    g.quadraticCurveTo(212, top + 4, bow, 48);
    g.quadraticCurveTo(212, bottom - 4, 150, bottom);
    g.lineTo(stern + 12, bottom);
    g.quadraticCurveTo(stern, bottom, stern, bottom - 14);
    g.lineTo(stern, top + 14);
    g.quadraticCurveTo(stern, top, stern + 12, top);
    g.fill();
  };
  shape(
    "boat",
    260,
    (g) => hull(g, 0),
    (g) => {
      hull(g, 9);
      hole(g, () => box(g, 36, 32, 128, 32, [6, 16, 16, 6]));
      box(g, 78, 38, 34, 20, 10); // baca
    },
  );

  canvas.width = WIDTH;
  canvas.height = ROW * jobs.length;
  const g = canvas.getContext("2d")!;
  jobs.forEach(([name, width, mask, draw], row) => {
    g.save();
    g.translate(0, row * ROW);
    // Kesme işlemi komşu satırlara taşmasın.
    g.beginPath();
    g.rect(0, 0, WIDTH, ROW);
    g.clip();
    draw(g);
    g.restore();
    icons[name] = { x: 0, y: row * ROW, width, height: ROW, mask };
  });
  return { url: canvas.toDataURL(), icons };
}

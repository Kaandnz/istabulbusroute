/** Çizgi parçaları için düz ızgara: "bu noktanın yanında ne var" sorusu bütün karoyu gezmeden cevaplanır. */
export interface Grid {
  /** Kare karonun kuzeybatı köşesine göre bir gözün boyu, metre. */
  cell: number;
  start: Uint32Array;
  items: Uint32Array;
}

export const CELLS = 64;
const at = (v: number, cell: number) => Math.min(CELLS - 1, Math.max(0, Math.floor(v / cell)));

/** `segments`: x0, y0, x1, y1... karo köşesine göre metre; y güneye doğru azalır. `reach`: parçanın kalınlığı. */
export function makeGrid(segments: ArrayLike<number>, size: number, reach: (i: number) => number): Grid {
  const cell = size / CELLS;
  const count = new Uint32Array(CELLS * CELLS + 1);
  const n = segments.length / 4;
  const over = (i: number, visit: (k: number) => void) => {
    const x0 = segments[i * 4];
    const y0 = -segments[i * 4 + 1];
    const x1 = segments[i * 4 + 2];
    const y1 = -segments[i * 4 + 3];
    const r = reach(i);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const long = dx * dx + dy * dy || 1;
    const far = (cell * 0.7072 + r) ** 2;
    const [u0, u1] = [at(Math.min(x0, x1) - r, cell), at(Math.max(x0, x1) + r, cell)];
    const [v0, v1] = [at(Math.min(y0, y1) - r, cell), at(Math.max(y0, y1) + r, cell)];
    for (let cy = v0; cy <= v1; cy++)
      for (let cx = u0; cx <= u1; cx++) {
        // Çapraz uzun parça, kutusundaki her göze değil yalnız geçtiği gözlere yazılır.
        const mx = (cx + 0.5) * cell - x0;
        const my = (cy + 0.5) * cell - y0;
        const edge = cx === 0 || cy === 0 || cx === CELLS - 1 || cy === CELLS - 1;
        let t = (mx * dx + my * dy) / long;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = mx - dx * t;
        const ey = my - dy * t;
        if (edge || ex * ex + ey * ey < far) visit(cy * CELLS + cx);
      }
  };
  for (let i = 0; i < n; i++) over(i, (k) => count[k + 1]++);
  for (let k = 1; k < count.length; k++) count[k] += count[k - 1];
  const start = count.slice();
  const items = new Uint32Array(start[CELLS * CELLS]);
  for (let i = 0; i < n; i++) over(i, (k) => (items[count[k]++] = i));
  return { cell, start, items };
}

/** Noktanın gözündeki parçalar. Göz, parçaların `reach` kadar taşmış hâlini tuttuğu için komşuya bakılmaz. */
export function look(grid: Grid, x: number, y: number, visit: (i: number) => void): void {
  const k = at(-y, grid.cell) * CELLS + at(x, grid.cell);
  for (let i = grid.start[k]; i < grid.start[k + 1]; i++) visit(grid.items[i]);
}

/** Noktanın parçaya uzaklığı ve en yakın yerinin oranı. */
export function foot(s: ArrayLike<number>, i: number, x: number, y: number): [d: number, t: number] {
  // En sık çağrılan hesap: ara dizi kurulmaz.
  const px = x - s[i * 4];
  const py = y - s[i * 4 + 1];
  const dx = s[i * 4 + 2] - s[i * 4];
  const dy = s[i * 4 + 3] - s[i * 4 + 1];
  let t = (px * dx + py * dy) / (dx * dx + dy * dy || 1);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - dx * t;
  const ey = py - dy * t;
  return [Math.sqrt(ex * ex + ey * ey), t];
}

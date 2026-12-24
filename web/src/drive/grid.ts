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
    const [x0, y0, x1, y1] = [segments[i * 4], -segments[i * 4 + 1], segments[i * 4 + 2], -segments[i * 4 + 3]];
    const r = reach(i);
    for (let cy = at(Math.min(y0, y1) - r, cell); cy <= at(Math.max(y0, y1) + r, cell); cy++)
      for (let cx = at(Math.min(x0, x1) - r, cell); cx <= at(Math.max(x0, x1) + r, cell); cx++) {
        // Çapraz uzun parça, kutusundaki her göze değil yalnız geçtiği gözlere yazılır.
        const [mx, my] = [(cx + 0.5) * cell, (cy + 0.5) * cell];
        const [dx, dy] = [x1 - x0, y1 - y0];
        const edge = cx === 0 || cy === 0 || cx === CELLS - 1 || cy === CELLS - 1;
        const t = Math.min(1, Math.max(0, ((mx - x0) * dx + (my - y0) * dy) / (dx * dx + dy * dy || 1)));
        if (edge || Math.hypot(mx - x0 - dx * t, my - y0 - dy * t) < cell * 0.7072 + r) visit(cy * CELLS + cx);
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

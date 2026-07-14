import { Maze, Tile } from "../maze/maze";
import { TILE, tileCenterX, tileCenterY } from "../config";

export const tkey = (c: number, r: number, cols: number) => r * cols + c;

// Supercover-ish line-of-sight between two cells: blocked if any cell strictly
// between them is a wall. The endpoints may be walls (a wall your light lands on
// is lit; the light stops there).
function losClear(maze: Maze, sc: number, sr: number, tc: number, tr: number): boolean {
  let x = sc;
  let y = sr;
  const dx = Math.abs(tc - sc);
  const dy = Math.abs(tr - sr);
  const stepX = sc < tc ? 1 : -1;
  const stepY = sr < tr ? 1 : -1;
  let err = dx - dy;
  // Walk from source to target; check intermediate cells only.
  let guard = 0;
  while (guard++ < 200) {
    if (x === tc && y === tr) return true;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += stepX;
    }
    if (e2 < dx) {
      err += dx;
      y += stepY;
    }
    if (x === tc && y === tr) return true;
    if (maze.tile(x, y) === Tile.Wall) return false; // hit a wall before target
  }
  return false;
}

// Tiles lit by the forager's straight-line light pocket within radius V. Walls
// the light lands on are included (and revealed). specs/sensing.md.
export function computeLight(maze: Maze, fx: number, fy: number, V: number): Set<number> {
  const lit = new Set<number>();
  const sc = Math.floor((fx - 64) / TILE);
  const sr = Math.floor((fy - 80) / TILE);
  const range = Math.ceil(V / TILE) + 1;
  const V2 = V * V;
  for (let r = sr - range; r <= sr + range; r++) {
    for (let c = sc - range; c <= sc + range; c++) {
      if (!maze.inBounds(c, r)) continue;
      const dxp = tileCenterX(c) - fx;
      const dyp = tileCenterY(r) - fy;
      if (dxp * dxp + dyp * dyp > V2) continue;
      if (losClear(maze, sc, sr, c, r)) lit.add(tkey(c, r, maze.cols));
    }
  }
  return lit;
}

// Whether a clear (wall-free) line exists between two points in tile space —
// used for predator light-sense line of sight and ink line blocking.
export function segmentClear(maze: Maze, ax: number, ay: number, bx: number, by: number): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.ceil(dist / 6);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    const c = Math.floor((x - 64) / TILE);
    const r = Math.floor((y - 80) / TILE);
    if (maze.tile(c, r) === Tile.Wall) return false;
  }
  return true;
}
